function lastMatch(text, pattern) {
  return [...text.matchAll(pattern)].at(-1) ?? null;
}

function parseInstallPercent(output) {
  const match = lastMatch(output, /Progress: (\d{1,3}(?:\.\d+)?)%/g);
  const percent = match ? Number(match[1]) : null;
  return percent !== null && percent <= 100 ? percent : null;
}

function describeInstallFailure(output) {
  const space = lastMatch(output, /Not enough available disk space! ([\d.]+) GiB < ([\d.]+) GiB/g);
  if (space) {
    return `Espaço em disco insuficiente: há ${space[1]} GiB livres e a instalação precisa de ${space[2]} GiB.`;
  }
  const store = lastMatch(output, /has to be installed via a third-party store: (.+)/g);
  if (store) {
    return `Este jogo precisa ser instalado por outra loja: ${store[1].trim()}.`;
  }
  if (/requires installation via Uplay/.test(output)) {
    return 'Este jogo precisa ser instalado pelo Ubisoft Connect.';
  }
  const denied = lastMatch(output, /No write access to "([^"\n]+)"/g);
  if (denied) {
    return `Sem permissão para gravar em ${denied[1]}. Escolha outra pasta.`;
  }
  if (/Login failed/.test(output)) {
    return 'A sessão Epic expirou. Desconecte e conecte a conta novamente em Configurações.';
  }
  const detail = lastMatch(
    output,
    /^(?: ! Failure: |\[[^\]\n]+\] (?:ERROR|CRITICAL): |(?=\w*(?:Error|Exception): ))(.+)$/gm,
  );
  return detail
    ? `A instalação Epic falhou. Detalhe do Legendary: ${detail[1].trim().slice(0, 300)}`
    : 'A instalação Epic falhou sem informar o motivo. Tente novamente.';
}

module.exports = {
  describeInstallFailure,
  parseInstallPercent,
};
