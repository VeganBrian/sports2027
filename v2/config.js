const local = ['localhost', '127.0.0.1'].includes(location.hostname);
export const apiBase = local ? location.origin + '/api' : 'https://sports-api-production-ecadd4aa.up.railway.app/api';
export const useEmbeddedAssets = location.hostname === 'veganbrian.github.io';
