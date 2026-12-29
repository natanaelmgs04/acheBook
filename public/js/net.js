// Por onde a tela conversa com os livros: no computador, direto com o servidor;
// no tablet, por uma camada que guarda o catálogo e funciona com o computador desligado.
export const tablet = document.documentElement.hasAttribute('data-tablet') ? await import('./tablet.js') : null;
export const net = tablet ? tablet.request : (path, opts) => fetch(path, opts);
