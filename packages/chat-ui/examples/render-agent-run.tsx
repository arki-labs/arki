// #region run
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
// #endregion run
