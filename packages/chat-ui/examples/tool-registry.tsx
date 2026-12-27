// #region registry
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
// #endregion registry
