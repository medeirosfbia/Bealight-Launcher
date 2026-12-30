const AUTH_HELPER_URL = 'https://legendary.gl/epiclogin';

function isEpicAuthorizationRedirect(input) {
  let url;
  try {
    url = new URL(input);
  } catch {
    return false;
  }

  return (
    url.protocol === 'https:' &&
    url.hostname === 'www.epicgames.com' &&
    url.pathname === '/id/api/redirect' &&
    url.searchParams.get('responseType') === 'code'
  );
}

function parseEpicAuthorizationResponse(body) {
  let response;
  try {
    response = JSON.parse(body);
  } catch {
    throw new Error('A Epic retornou uma resposta de login inválida.');
  }

  const code = response?.authorizationCode;
  if (
    typeof code !== 'string' ||
    !code.trim() ||
    code.length > 4096 ||
    /[\r\n]/.test(code)
  ) {
    throw new Error('A Epic não retornou um código de autorização válido.');
  }
  return code.trim();
}

module.exports = {
  AUTH_HELPER_URL,
  isEpicAuthorizationRedirect,
  parseEpicAuthorizationResponse,
};
