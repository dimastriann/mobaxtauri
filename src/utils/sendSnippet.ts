import { emit } from '@tauri-apps/api/event';

export function sendSnippet(id: string, command: string) {
  return emit(`snippet-execute-${id}`, command.endsWith('\n') ? command : command + '\n');
}
