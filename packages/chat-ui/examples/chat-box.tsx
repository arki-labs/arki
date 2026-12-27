// #region chat
import { AssistantRuntimeProvider, useLocalRuntime, type ChatModelAdapter } from '@assistant-ui/react';

import { Composer, ComposerInput, ComposerSend } from '@arki/chat-ui/composer';
import { AssistantMessage, UserMessage } from '@arki/chat-ui/message';
import { ThreadMessages, ThreadRoot, ThreadViewport } from '@arki/chat-ui/thread';

// Replace this with a call to your own server. It returns the assistant's reply.
const adapter: ChatModelAdapter = {
  async run() {
    return { content: [{ type: 'text', text: 'Hello from the model.' }] };
  },
};

export function ChatBox() {
  const runtime = useLocalRuntime(adapter);

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ThreadRoot>
        <ThreadViewport>
          <ThreadMessages components={{ UserMessage, AssistantMessage }} />
        </ThreadViewport>
        <Composer>
          <ComposerInput placeholder="Write a message" />
          <ComposerSend />
        </Composer>
      </ThreadRoot>
    </AssistantRuntimeProvider>
  );
}
// #endregion chat
