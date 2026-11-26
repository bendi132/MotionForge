import { ENVIRONMENTS, LIGHTING } from '../scene/presets';

export interface RemoteContext {
  bones: string[];
  duration: number;
  legs: number;
}

const instructions = (c: RemoteContext) => `You translate animation requests into JSON commands for a 3D animation app.
Reply with JSON only: {"commands": [...]}. Allowed commands:
{"type":"environment","id":one of ${JSON.stringify(Object.keys(ENVIRONMENTS))}}
{"type":"lighting","id":one of ${JSON.stringify(Object.keys(LIGHTING))}}
{"type":"duration","seconds":0.5-120}
{"type":"gait","gait":"walk"|"run"|"crawl","pace":0.25-3,"heading":-180..180}
{"type":"motion","name":"idle"|"fly"|"turn"|"jump"|"mechanical"}
{"type":"rotate","bone":exact bone name,"time":seconds,"degrees":[x,y,z]}  (Y is up; one keyframe each)
{"type":"camera","shot":"front"|"side"|"top"|"threeQuarter"|"closeup"|"track"|"orbit"|"cinematic"}
Current duration: ${c.duration}s. Assigned legs: ${c.legs}. Bones: ${JSON.stringify(c.bones)}.
Use gait or motion for whole-body movement; use rotate only for specific custom poses.`;

/**
 * Sends the request to the Anthropic API using the user's own key. Only the prompt, bone names,
 * duration and leg count leave the browser; model geometry is never sent.
 */
export async function askClaude(prompt: string, context: RemoteContext, key: string, model: string): Promise<unknown> {
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({ model, max_tokens: 4000, system: instructions(context), messages: [{ role: 'user', content: prompt }] }),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error?.message ?? `The AI service answered with status ${response.status}.`);
  }
  const body = await response.json();
  const text: string = (body.content ?? []).map((b: { text?: string }) => b.text ?? '').join('');
  const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
  try {
    return JSON.parse(json);
  } catch {
    throw new Error('The AI reply could not be understood.');
  }
}
