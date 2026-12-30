const EXTERNAL_LINKS = new Map([
  ['legendary-source', 'https://github.com/legendary-gl/legendary'],
]);

function getExternalLinkUrl(linkId) {
  const url = EXTERNAL_LINKS.get(linkId);
  if (!url) {
    throw new Error('Link externo não permitido.');
  }
  return url;
}

module.exports = {
  getExternalLinkUrl,
};
