// O que as telas do sistema, vindas da internet, podem pedir ao aplicativo. So
// isto: nenhuma tela alcanca arquivo, rede da academia ou o Node. O principal
// ainda confere de que endereco veio cada pedido.
const { contextBridge, ipcRenderer } = require('electron');

const pedir = (canal, dados) => ipcRenderer.invoke(canal, dados).then((r) => { if (!r.ok) throw new Error(r.erro); return r.resultado; });

contextBridge.exposeInMainWorld('gymDesktop', Object.freeze({
  situacao: () => pedir('sistema:situacao'),
  conectar: ({ id, nome, chave, unidade_id: unidadeId }) => pedir('sistema:conectar', { id, nome, chave, unidade_id: unidadeId }),
  desconectar: () => pedir('sistema:desconectar'),
  sessao: (nome) => pedir('sistema:sessao', nome ? String(nome).slice(0, 80) : null),
}));
