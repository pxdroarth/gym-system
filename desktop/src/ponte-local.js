// Ponte das telas que moram no aplicativo (primeira abertura, aviso de queda e
// entrada sem internet).
const { contextBridge, ipcRenderer } = require('electron');

const pedir = (canal, dados) => ipcRenderer.invoke(canal, dados).then((r) => { if (!r.ok) throw Object.assign(new Error(r.erro), { code: r.code }); return r.resultado; });

contextBridge.exposeInMainWorld('gymLocal', Object.freeze({
  estado: () => pedir('local:estado'),
  aoMudar: (fn) => { ipcRenderer.on('local:estado', (_e, estado) => fn(estado)); },
  configurar: (endereco) => pedir('local:configurar', String(endereco)),
  mostrar: (modo) => pedir('local:mostrar', modo),
  tentar: () => pedir('local:tentar'),
  buscar: (termo) => pedir('local:buscar', String(termo)),
  registrar: (dados) => pedir('local:registrar', dados),
  liberar: (dados) => pedir('local:liberar', dados),
  ultimas: () => pedir('local:ultimas'),
}));
