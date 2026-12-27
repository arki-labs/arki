// #region app
import { fetchRuntimeEventStream } from '@arki/ai';
import { useRuntimeStream } from '@arki/ai/react';
import { RuntimeConversation } from '@arki/chat-ui/runtime-conversation';

export function AssessPage() {
  const { state, run, stop, isStreaming } = useRuntimeStream();

  return (
    <div>
      <button onClick={() => void run(signal => fetchRuntimeEventStream('/api/assess', { signal }))}>Start</button>
      {isStreaming ? <button onClick={stop}>Stop</button> : null}
      <RuntimeConversation state={state} />
    </div>
  );
}
// #endregion app
