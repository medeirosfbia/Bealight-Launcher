// O Electron antepõe "Error invoking remote method '...': Error: " aos erros do
// processo principal; só a mensagem original interessa a quem usa o app.
export function getErrorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof Error)) {
    return fallback;
  }
  return (
    error.message.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, '') ||
    fallback
  );
}
