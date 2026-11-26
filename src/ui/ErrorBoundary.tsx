import { Component, type ReactNode } from 'react';
import { saveProject } from '../project/actions';

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="fatal">
        <h1>Something went wrong</h1>
        <p>{this.state.error.message}</p>
        <p>MotionForge needs a browser with WebGL 2. You can try saving your work, then reload.</p>
        <button onClick={saveProject}>Save project</button>
        <button onClick={() => location.reload()}>Reload</button>
      </div>
    );
  }
}
