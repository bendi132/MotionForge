import { useState } from 'react';
import { describe, parseLocally, runCommand, validateCommands, type Command } from '../assistant/commands';
import { askClaude, askGemini, type Provider } from '../assistant/remote';
import { state, useStore } from '../state/store';
import { Section, Select, Toggle } from './controls';

const EXAMPLES = [
  'Make the ant walk slowly across the moss', 'Create a cinematic close-up',
  'Make the camera follow the insect', 'Create a 10-second idle animation',
];

export function AssistantPanel() {
  const doc = useStore((s) => s.doc);
  const [prompt, setPrompt] = useState('');
  const [plan, setPlan] = useState<Command[] | null>(null);
  const [useApi, setUseApi] = useState(false);
  const [provider, setProvider] = useState<Provider>('gemini');
  const [consent, setConsent] = useState(false);
  const [key, setKey] = useState('');
  const [model, setModel] = useState('gemini-2.5-flash');
  const switchProvider = (p: Provider) => {
    setProvider(p);
    setModel(p === 'gemini' ? 'gemini-2.5-flash' : 'claude-sonnet-5-5');
    setPlan(null);
  };
  const [working, setWorking] = useState(false);
  const understand = async () => {
    setPlan(null);
    const { notify } = state();
    try {
      const names = doc.rig.bones.map((b) => b.name);
      let commands: Command[];
      if (useApi) {
        if (!key || !consent) return notify('Enter your API key and allow sending the request first.', 'warn');
        setWorking(true);
        const ctx = { bones: names, duration: doc.animation.duration, legs: Object.keys(doc.rig.legs).length };
        const reply = provider === 'gemini' ? await askGemini(prompt, ctx, key, model) : await askClaude(prompt, ctx, key, model);
        commands = validateCommands(reply, names);
      } else commands = validateCommands(parseLocally(prompt), names);
      if (!commands.length) notify('I did not understand that. Try one of the examples, or mention a motion, scene or camera shot.', 'warn');
      else setPlan(commands);
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setWorking(false);
    }
  };
  return (
    <>
      <Section title="Describe what you want">
        <textarea rows={3} value={prompt} placeholder="e.g. Make the ant walk slowly across the moss" onChange={(e) => { setPrompt(e.target.value); setPlan(null); }} />
        <div className="row">
          {EXAMPLES.map((x) => <button key={x} className="small" onClick={() => { setPrompt(x); setPlan(null); }}>{x}</button>)}
        </div>
        <button className="wide primary" disabled={!prompt.trim() || working} onClick={understand}>{working ? 'Thinking…' : 'Plan it'}</button>
        {plan && (
          <div className="plan">
            <ol>{plan.map((c, i) => <li key={i}>{describe(c)}</li>)}</ol>
            <button className="wide primary" onClick={() => {
              for (const c of plan) if (!runCommand(c)) break;
              setPlan(null);
            }}>Apply</button>
          </div>
        )}
        <p className="hint">{useApi ? `Using the ${provider === 'gemini' ? 'Gemini' : 'Claude'} API.` : 'Built-in offline assistant: understands common English requests. Nothing leaves your computer.'}</p>
      </Section>
      <Section title="Optional AI connection" open={false}>
        <Toggle label="Use an online AI for planning" checked={useApi} onChange={(v) => { setUseApi(v); setPlan(null); }} />
        {useApi && (
          <>
            <Select<Provider>
              label="Provider" value={provider}
              options={[['gemini', 'Google Gemini (recommended)'], ['claude', 'Anthropic Claude']]}
              onChange={switchProvider}
            />
            <label className="field"><span>API key</span><input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /></label>
            <label className="field"><span>Model</span><input value={model} onChange={(e) => setModel(e.target.value)} /></label>
            <Toggle label={`Send my request, bone names, duration and leg count to ${provider === 'gemini' ? 'Google' : 'Anthropic'}`} checked={consent} onChange={setConsent} />
            <p className="hint">The key is kept only in memory until you leave this panel and is never saved. Model files are never sent. API usage is billed to your Google or Anthropic account.</p>
          </>
        )}
      </Section>
    </>
  );
}
