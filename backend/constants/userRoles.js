const USER_ROLES = Object.freeze({
  PLATFORM_ADMIN: 'platform_admin',
  OWNER: 'owner',
  ADMIN: 'admin',
  GESTOR: 'gestor',
  FINANCEIRO: 'financeiro',
  RECEPCAO: 'recepcao',
  OPERADOR_ACESSO: 'operador_acesso',
});

const USER_STATUS = Object.freeze({
  ATIVO: 'ativo',
  INATIVO: 'inativo',
  BLOQUEADO: 'bloqueado',
});

const PERMISSIONS = Object.freeze({
  USUARIOS_VISUALIZAR: 'usuarios:visualizar',
  USUARIOS_CRIAR: 'usuarios:criar',
  USUARIOS_ALTERAR_PAPEL: 'usuarios:alterar_papel',
  USUARIOS_ALTERAR_STATUS: 'usuarios:alterar_status',
  USUARIOS_ALTERAR_UNIDADES: 'usuarios:alterar_unidades',
  FECHAMENTO_FECHAR: 'fechamento:fechar',
  FECHAMENTO_REABRIR: 'fechamento:reabrir',
  // Acesso ao modulo Financeiro (dashboard, contas, plano de contas, ativos,
  // orcamento e fechamento). Mesma regra do frontend (NAV_FINANCEIRO):
  // platform_admin, owner, admin e financeiro.
  FINANCEIRO_ACESSAR: 'financeiro:acessar',
  FINANCEIRO_SINCRONIZAR: 'financeiro:sincronizar',
  ALUNOS_ALTERAR_STATUS_VENCIMENTO: 'alunos:alterar_status_vencimento',
  ALUNOS_EDITAR: 'alunos:editar',
  MENSALIDADES_EMITIR_PADRAO: 'mensalidades:emitir_padrao',
  MENSALIDADES_DESCONTO: 'mensalidades:desconto',
  MENSALIDADES_GERENCIAR: 'mensalidades:gerenciar',
  PLANO_CONTAS_GERENCIAR_REDE: 'plano_contas:gerenciar_rede',
  RELATORIOS_REDE_INTEGRAL: 'relatorios:rede_integral',
  PAGAMENTOS_REGISTRAR: 'pagamentos:registrar',
  VENDAS_REGISTRAR: 'vendas:registrar',
  // Leitura de vendas, produtos e planos (decisao do dono, 22/12/2026): todos
  // os papeis, menos o operador de acesso.
  VENDAS_VISUALIZAR: 'vendas:visualizar',
  PRODUTOS_VISUALIZAR: 'produtos:visualizar',
  PLANOS_VISUALIZAR: 'planos:visualizar',
  // Relatorios de operacao (inadimplencia, ausentes, frequencia e vendas):
  // gestor, financeiro, admin e dono. Os financeiros exigem financeiro:acessar.
  RELATORIOS_VISUALIZAR: 'relatorios:visualizar',
  PRODUTOS_GERENCIAR: 'produtos:gerenciar',
  REVERSAO_EXECUTAR: 'reversao:executar',
  // Estorno de venda (L04, DN-3). Cada etapa tem permissao propria, ligada ao
  // papel e validada na unidade do escopo: solicitar (recepcao, gestor,
  // financeiro, admin, dono), aprovar no sistema (gestor, admin, dono),
  // registrar autorizacao externa por WhatsApp ou e-mail (recepcao,
  // financeiro, admin, dono) e executar (recepcao, financeiro, admin, dono).
  VENDAS_ESTORNO_SOLICITAR: 'vendas:estorno_solicitar',
  VENDAS_ESTORNO_APROVAR: 'vendas:estorno_aprovar',
  VENDAS_ESTORNO_REGISTRAR_AUTORIZACAO: 'vendas:estorno_registrar_autorizacao',
  VENDAS_ESTORNO_EXECUTAR: 'vendas:estorno_executar',
  // Estorno de pagamento do aluno (L04, sublote A; decisoes de 16/11 e
  // 20/11/2026): solicitar (recepcao, gestor, financeiro, admin, dono),
  // aprovar (admin e dono), registrar autorizacao externa (recepcao,
  // financeiro, admin, dono) e executar (financeiro, admin, dono).
  PAGAMENTOS_ESTORNO_SOLICITAR: 'pagamentos:estorno_solicitar',
  PAGAMENTOS_ESTORNO_APROVAR: 'pagamentos:estorno_aprovar',
  PAGAMENTOS_ESTORNO_REGISTRAR_AUTORIZACAO: 'pagamentos:estorno_registrar_autorizacao',
  PAGAMENTOS_ESTORNO_EXECUTAR: 'pagamentos:estorno_executar',
  // Pendencias por estorno e contato com o aluno (L04, sublote B; decisoes de
  // 20/11 e 26/11/2026): recepcao, gestor, financeiro, admin e dono.
  PENDENCIAS_VER: 'pendencias:ver',
  // Estorno de baixa de conta financeira (L04, sublote C; decisoes de 20/11 e
  // 26/11/2026): solicitar (financeiro, admin, dono), aprovar (admin e dono),
  // registrar autorizacao externa e executar (financeiro, admin, dono).
  CONTAS_BAIXA_ESTORNO_SOLICITAR: 'contas:baixa_estorno_solicitar',
  CONTAS_BAIXA_ESTORNO_APROVAR: 'contas:baixa_estorno_aprovar',
  CONTAS_BAIXA_ESTORNO_REGISTRAR_AUTORIZACAO: 'contas:baixa_estorno_registrar_autorizacao',
  CONTAS_BAIXA_ESTORNO_EXECUTAR: 'contas:baixa_estorno_executar',
  // Caixa do turno (L04, sublote E; decisoes de 27/11/2026): operar o proprio
  // caixa (recepcao, gestor, financeiro, admin, dono); encerrar o caixa de outra
  // pessoa (gestor, admin, dono); conferir diferencas (financeiro, admin, dono).
  CAIXA_OPERAR: 'caixa:operar',
  CAIXA_ENCERRAR_OUTROS: 'caixa:encerrar_outros',
  CAIXA_CONFERIR: 'caixa:conferir',
  // Correcao do meio registrado (L04, sublote F): financeiro, admin e dono.
  MEIO_CORRIGIR: 'financeiro:corrigir_meio',
  ALUNOS_CONTATO_REGISTRAR: 'alunos:contato_registrar',
  // Cancelamento e trancamento (10/12/2026): recepcao pede, gestor aprova.
  ALUNOS_CONTRATO_SOLICITAR: 'alunos:contrato_solicitar',
  ALUNOS_CONTRATO_APROVAR: 'alunos:contrato_aprovar',
  // Ver mensalidades e pagamentos dos alunos: todos, menos o operador de acesso.
  MENSALIDADES_VISUALIZAR: 'mensalidades:visualizar',
  ACESSO_LIBERACAO_MANUAL: 'acesso:liberacao_manual',
  ACESSO_CREDENCIAIS_VISUALIZAR: 'acesso:credenciais_visualizar',
  // Central de integracoes (22/12/2026): cadastrar equipamento (admin e dono),
  // acompanhar (gestor, recepcao, operador de acesso, admin e dono) e cadastrar
  // facial, digital ou cartao do aluno (recepcao, gestor, admin e dono).
  INTEGRACOES_GERENCIAR: 'integracoes:gerenciar',
  INTEGRACOES_MONITORAR: 'integracoes:monitorar',
  ACESSO_CREDENCIAIS_GERENCIAR: 'acesso:credenciais_gerenciar',
  // So o dono e a conta master criam unidade (decisao de 22/12/2026).
  UNIDADES_CRIAR: 'unidades:criar',
  PLANOS_CONTRATAR_RENOVAR: 'planos:contratar_renovar',
  PLANOS_GERENCIAR: 'planos:gerenciar',
  ALUNOS_ALTERAR_PLANO_COM_DEPENDENTES: 'alunos:alterar_plano_com_dependentes',
  LOGS_VISUALIZAR_TOTAL: 'logs:visualizar_total',
  LOGS_VISUALIZAR_ESCOPO: 'logs:visualizar_escopo',
  TENANT_CONSOLIDADO_VISUALIZAR: 'tenant:consolidado_visualizar',
  PLATFORM_ONBOARDING_EXECUTAR: 'platform:onboarding_executar',
  PLATFORM_TENANT_CONFIGURAR: 'platform:tenant_configurar',
  // Rotinas e copias do banco: a copia tem dados de todas as Redes.
  PLATFORM_ROTINAS: 'platform:rotinas',
});

const PLATFORM_ONLY_PERMISSIONS = [
  PERMISSIONS.LOGS_VISUALIZAR_TOTAL,
  PERMISSIONS.PLATFORM_ONBOARDING_EXECUTAR,
  PERMISSIONS.PLATFORM_TENANT_CONFIGURAR,
  PERMISSIONS.PLATFORM_ROTINAS,
];

const OWNER_ONLY_PERMISSIONS = [
  PERMISSIONS.FECHAMENTO_REABRIR,
  PERMISSIONS.PLANOS_GERENCIAR,
  PERMISSIONS.PLANO_CONTAS_GERENCIAR_REDE,
  PERMISSIONS.RELATORIOS_REDE_INTEGRAL,
  PERMISSIONS.UNIDADES_CRIAR,
];

const ACADEMIA_ADMIN_PERMISSIONS = Object.values(PERMISSIONS).filter(
  (permission) => !PLATFORM_ONLY_PERMISSIONS.includes(permission)
);

const LEITURA_COMERCIAL = [
  PERMISSIONS.MENSALIDADES_VISUALIZAR,
  PERMISSIONS.VENDAS_VISUALIZAR,
  PERMISSIONS.PRODUTOS_VISUALIZAR,
  PERMISSIONS.PLANOS_VISUALIZAR,
];

// Gestor e recepcao liberam a entrada na mao, com motivo (22/12/2026).
const BALCAO = [
  PERMISSIONS.ACESSO_LIBERACAO_MANUAL,
  PERMISSIONS.INTEGRACOES_MONITORAR,
  PERMISSIONS.ACESSO_CREDENCIAIS_VISUALIZAR,
  PERMISSIONS.ACESSO_CREDENCIAIS_GERENCIAR,
];

const ROLE_PERMISSIONS = Object.freeze({
  // Conta master (decisao do dono, 16/12/2026): o admin da plataforma tem
  // todas as permissoes, inclusive as operacionais da academia (caixa,
  // vendas, estornos, fechamento). Cada acao continua na auditoria com o nome
  // e o papel de quem fez.
  [USER_ROLES.PLATFORM_ADMIN]: Object.values(PERMISSIONS),
  [USER_ROLES.OWNER]: ACADEMIA_ADMIN_PERMISSIONS,
  [USER_ROLES.ADMIN]: ACADEMIA_ADMIN_PERMISSIONS.filter(
    (permission) => !OWNER_ONLY_PERMISSIONS.includes(permission)
  ),
  [USER_ROLES.GESTOR]: [
    ...LEITURA_COMERCIAL,
    ...BALCAO,
    PERMISSIONS.RELATORIOS_VISUALIZAR,
    PERMISSIONS.VENDAS_REGISTRAR,
    PERMISSIONS.VENDAS_ESTORNO_SOLICITAR,
    PERMISSIONS.VENDAS_ESTORNO_APROVAR,
    PERMISSIONS.PAGAMENTOS_ESTORNO_SOLICITAR,
    PERMISSIONS.PENDENCIAS_VER,
    PERMISSIONS.ALUNOS_CONTATO_REGISTRAR,
    PERMISSIONS.CAIXA_OPERAR,
    PERMISSIONS.CAIXA_ENCERRAR_OUTROS,
    PERMISSIONS.PRODUTOS_GERENCIAR,
    PERMISSIONS.ALUNOS_ALTERAR_STATUS_VENCIMENTO,
    PERMISSIONS.ALUNOS_CONTRATO_SOLICITAR,
    PERMISSIONS.ALUNOS_CONTRATO_APROVAR,
    PERMISSIONS.ALUNOS_EDITAR,
    PERMISSIONS.MENSALIDADES_EMITIR_PADRAO,
    PERMISSIONS.MENSALIDADES_DESCONTO,
    PERMISSIONS.PAGAMENTOS_REGISTRAR,
    PERMISSIONS.ALUNOS_ALTERAR_PLANO_COM_DEPENDENTES,
  ],
  [USER_ROLES.FINANCEIRO]: [
    ...LEITURA_COMERCIAL,
    PERMISSIONS.RELATORIOS_VISUALIZAR,
    PERMISSIONS.MENSALIDADES_DESCONTO,
    PERMISSIONS.FINANCEIRO_ACESSAR,
    PERMISSIONS.REVERSAO_EXECUTAR,
    PERMISSIONS.VENDAS_ESTORNO_SOLICITAR,
    PERMISSIONS.VENDAS_ESTORNO_REGISTRAR_AUTORIZACAO,
    PERMISSIONS.VENDAS_ESTORNO_EXECUTAR,
    PERMISSIONS.PAGAMENTOS_ESTORNO_SOLICITAR,
    PERMISSIONS.PAGAMENTOS_ESTORNO_REGISTRAR_AUTORIZACAO,
    PERMISSIONS.PAGAMENTOS_ESTORNO_EXECUTAR,
    PERMISSIONS.PENDENCIAS_VER,
    PERMISSIONS.ALUNOS_CONTATO_REGISTRAR,
    PERMISSIONS.CONTAS_BAIXA_ESTORNO_SOLICITAR,
    PERMISSIONS.CONTAS_BAIXA_ESTORNO_REGISTRAR_AUTORIZACAO,
    PERMISSIONS.CONTAS_BAIXA_ESTORNO_EXECUTAR,
    PERMISSIONS.CAIXA_OPERAR,
    PERMISSIONS.CAIXA_CONFERIR,
    PERMISSIONS.MEIO_CORRIGIR,
  ],
  [USER_ROLES.RECEPCAO]: [
    ...LEITURA_COMERCIAL,
    ...BALCAO,
    PERMISSIONS.ALUNOS_CONTRATO_SOLICITAR,
    PERMISSIONS.VENDAS_REGISTRAR,
    PERMISSIONS.VENDAS_ESTORNO_SOLICITAR,
    PERMISSIONS.VENDAS_ESTORNO_REGISTRAR_AUTORIZACAO,
    PERMISSIONS.VENDAS_ESTORNO_EXECUTAR,
    PERMISSIONS.PAGAMENTOS_ESTORNO_SOLICITAR,
    PERMISSIONS.PAGAMENTOS_ESTORNO_REGISTRAR_AUTORIZACAO,
    PERMISSIONS.PENDENCIAS_VER,
    PERMISSIONS.ALUNOS_CONTATO_REGISTRAR,
    PERMISSIONS.CAIXA_OPERAR,
    PERMISSIONS.ALUNOS_EDITAR,
    PERMISSIONS.MENSALIDADES_EMITIR_PADRAO,
    PERMISSIONS.PAGAMENTOS_REGISTRAR,
  ],
  [USER_ROLES.OPERADOR_ACESSO]: [
    PERMISSIONS.ACESSO_LIBERACAO_MANUAL,
    PERMISSIONS.INTEGRACOES_MONITORAR,
  ],
});

function isValidRole(role) {
  return Object.values(USER_ROLES).includes(role);
}

function isValidStatus(status) {
  return Object.values(USER_STATUS).includes(status);
}

function roleHasPermission(role, permission) {
  return (ROLE_PERMISSIONS[role] || []).includes(permission);
}


// Configuracoes da unidade (politicas, encargos, caixa obrigatorio, politicas
// de estorno e de retorno): o dono da rede e o admin da plataforma, que e a
// conta master (decisao do dono, 10/12/2026). A auditoria registra quem alterou.
function podeConfigurarUnidade(papel) {
  return papel === USER_ROLES.OWNER || papel === USER_ROLES.PLATFORM_ADMIN;
}

module.exports = {
  podeConfigurarUnidade,
  USER_ROLES,
  USER_ROLE_VALUES: Object.values(USER_ROLES),
  USER_STATUS,
  USER_STATUS_VALUES: Object.values(USER_STATUS),
  PERMISSIONS,
  ROLE_PERMISSIONS,
  isValidRole,
  isValidStatus,
  roleHasPermission,
};
