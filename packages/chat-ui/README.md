# @arki/chat-ui

> Chat and agent UI for React: assistant-ui chat pieces, tool cards, approval cards and a renderer for `@arki/ai` runs.

Draws an AI agent run in your React page: the status, the text, and one card per tool call. Use it when you show an `@arki/ai` run to a user, or need chat building blocks (thinking block, approval card, step list) styled with `@arki/ui`.

- [Install](#install)
- [Quick start](#quick-start)
- [When not to use this](#when-not-to-use-this)
- [Runtime support](#runtime-support)
- [Common tasks](#common-tasks)
- [Failure behaviour](#failure-behaviour)
- [Limits](#limits)
- [Public imports](#public-imports)

## Install

```sh
bun add @arki/chat-ui @arki/ai @arki/ui react react-dom
```

```sh
npm install @arki/chat-ui @arki/ai @arki/ui react react-dom
```

Then set up, in this order:

1. Set up `@arki/ui` first: its [Install and Quick start](https://github.com/arki-labs/arki/blob/main/packages/ui/README.md#install) give you the Tailwind v4 colour tokens and the `@source` line the components need. Do steps 1 and 2 there.
2. Add one more `@source` line to the same CSS file, so Tailwind also scans these components: `@source '../node_modules/@arki/chat-ui/src';` (the path goes from your CSS file to `node_modules`).
3. Import the chat stylesheet once, in your CSS entry: `@import '@arki/chat-ui/styles/chat.css';`. It adds the chat animations to your Tailwind theme.

## Quick start

Render a running agent. `RuntimeConversation` takes the `RuntimeUiState` that `@arki/ai` builds from a run's events. It draws the status pill, the tool calls and the text.

```tsx from="examples/render-agent-run.tsx#run"
import { renderToStaticMarkup } from 'react-dom/server';

import type { RuntimeUiState } from '@arki/ai';
import { RuntimeConversation } from '@arki/chat-ui/runtime-conversation';

const state: RuntimeUiState = {
  status: 'running',
  text: 'Asking the oven where order ord_42 went.',
  toolCalls: [{ tool: 'lookupOrder', status: 'running' }],
};

const html = renderToStaticMarkup(<RuntimeConversation state={state} />);

console.log(html.includes('lookupOrder'), html.includes('Asking the oven where order ord_42 went.'));
// true true
```

In an app, you do not build the state by hand. `useRuntimeStream()` from `@arki/ai/react` builds it from your server's event stream, and you pass it to `RuntimeConversation`:

```tsx from="examples/run-in-app.tsx#app"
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
```

## When not to use this

- You build a React Native app. These components render DOM elements.
- You need a chat UI with no Tailwind. The classes assume Tailwind and the `@arki/ui` tokens.
- You want a full chat product with accounts and history. This is the view layer only.
- You do not use `@arki/ai`. `RuntimeConversation` and `AgentPanel` need its `RuntimeUiState`. The other components do not.

## Runtime support

Browsers, with React 18 or 19. Components render on the server too, and every file is marked `'use client'`. The package ships TypeScript and TSX source, so your bundler must compile it. Vite does by default. Next.js needs `transpilePackages: ['@arki/chat-ui']`. The full table is in [docs/runtimes.md](./docs/runtimes.md).

## Common tasks

### Show a custom widget for one tool

Map a tool name to your own component with the tool registry. A tool with no widget gets `undefined` from `getComponent`.

```tsx from="examples/tool-registry.tsx#registry"
import { renderToStaticMarkup } from 'react-dom/server';

import { createToolRegistry, ToolRegistryProvider, useToolRegistry } from '@arki/chat-ui/tool-registry';

function OrderCard({ args }: { args: Record<string, unknown>; result: unknown; status: string }) {
  return <p>Order {String(args.id)}</p>;
}

const registry = createToolRegistry({ lookupOrder: OrderCard });

function ToolView({ toolName }: { toolName: string }) {
  const Component = useToolRegistry().getComponent(toolName);
  return Component ? <Component args={{ id: 'ord_42' }} result={null} status="complete" /> : <p>No widget</p>;
}

const widget = renderToStaticMarkup(
  <ToolRegistryProvider registry={registry}>
    <ToolView toolName="lookupOrder" />
  </ToolRegistryProvider>,
);

console.log(widget);
// <p>Order ord_42</p>
```

### Show markdown in the text

`RuntimeConversation` prints `state.text` as plain text. Pass `renderText` to format it, for example with `react-markdown`: `<RuntimeConversation state={state} renderText={text => <Markdown>{text}</Markdown>} />`.

### Build a chat box

`ThreadRoot`, `Composer` and the message components need an assistant-ui runtime above them. `useLocalRuntime` makes one from an adapter that calls your server.

```tsx from="examples/chat-box.tsx#chat"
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
```

## Failure behaviour

Components do not return failures. They render what they are given. A hook used outside its provider throws.

| Failure | Code | When | What you do |
| --- | --- | --- | --- |
| `Error` "useToolRegistry must be used within a ToolRegistryProvider", from `useToolRegistry` in `@arki/chat-ui/tool-registry` | none | The hook runs outside a `ToolRegistryProvider`. | Wrap the tree in `ToolRegistryProvider`. |
| `undefined` from `getComponent(name)` | none | A tool has no widget in the registry. | Fall back to `ToolCall`. |
| A tool card shows an error | none | A tool call has `status: 'error'` (it shows its `error` text) or `failed` (it shows `failure.message`). | Read the text. Nothing to catch. |
| `RuntimeConversation` shows `state.error` | none | `state.status` is `error`. | Show a retry button next to it. |

## Limits

- Text is not parsed as markdown. Pass `renderText` to format it. `MarkdownMessage` only styles content you already rendered.
- Tool call keys are the tool name plus its index. Reordering `state.toolCalls` remounts the cards, so only append to it.
- Tool names map to one widget. `createToolRegistry({ search: A })` followed by `register('search', B)` replaces A for every reader of that registry, with no warning.
- `Thread` parts, `Composer` and message parts need an assistant-ui runtime above them.
- Without Tailwind, the stylesheet and the `@arki/ui` tokens, components render unstyled and the animations are missing.

## Public imports

Each component file is its own subpath. [`llms.txt`](./llms.txt) lists every export name.

| Import | Gives you |
| --- | --- |
| `@arki/chat-ui/runtime-conversation` | `RuntimeConversation`, `runtimeStatusToAgentStatus`: draws a whole agent run. |
| `@arki/chat-ui/agent-panel` | `AgentPanel`: a panel around an agent run. |
| `@arki/chat-ui/thread` | The chat thread parts (`ThreadRoot`, `ThreadViewport`, `ThreadMessages`). |
| `@arki/chat-ui/message` | The user, assistant and system message components. |
| `@arki/chat-ui/composer` | The message box (`Composer`, `ComposerInput`, `ComposerSend`). |
| `@arki/chat-ui/action-bar` | Copy, reload and edit buttons on a message. |
| `@arki/chat-ui/branch-picker` | A picker for message branches. |
| `@arki/chat-ui/tool-call` | A card for one tool call. |
| `@arki/chat-ui/thinking-block` | A collapsible block for model thinking. |
| `@arki/chat-ui/approval-card` | A card that asks the user to approve an action. |
| `@arki/chat-ui/step-indicator` | A list of steps with their state. |
| `@arki/chat-ui/agent-status` | The status pill. |
| `@arki/chat-ui/code-block` | Code with a copy button. |
| `@arki/chat-ui/markdown-message` | Styles for markdown you rendered yourself. |
| `@arki/chat-ui/tool-registry` | `createToolRegistry`, `ToolRegistryProvider`, `useToolRegistry`. |
| `@arki/chat-ui/types` | `ToolCallStatus`, `AgentStatusType`, `ApprovalResult`, `AgentStep`, `ToolCallMeta`. |
| `@arki/chat-ui/styles/chat.css` | The chat animations. |

## Documentation

- [Components](docs/components.md): every component and its props.
- [Recipe: render an agent run](docs/recipes/render-agent-run.md): one command and its expected output.
- [Agent guide](docs/agent-guide.md): tasks and rules for agents.
- [docs/runtimes.md](docs/runtimes.md): where it runs.
- [llms.txt](llms.txt): the import map.

## Support

Report bugs at [github.com/arki-labs/arki/issues](https://github.com/arki-labs/arki/issues).
