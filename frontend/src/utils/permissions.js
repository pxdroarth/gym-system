export const ROLES = Object.freeze({
  PLATFORM_ADMIN: "platform_admin",
  OWNER: "owner",
  ADMIN: "admin",
  GESTOR: "gestor",
  FINANCEIRO: "financeiro",
  RECEPCAO: "recepcao",
  OPERADOR_ACESSO: "operador_acesso",
});

export const UI_PERMISSIONS = Object.freeze({
  NAV_DASHBOARD: "nav:dashboard",
  NAV_ALUNOS: "nav:alunos",
  NAV_PRODUTOS: "nav:produtos",
  NAV_VENDAS: "nav:vendas",
  NAV_PLANOS: "nav:planos",
  NAV_ASSOCIACOES: "nav:associacoes",
  NAV_FINANCEIRO: "nav:financeiro",
  NAV_USUARIOS_INTERNOS: "nav:usuarios-internos",
  NAV_TENANT_OVERVIEW: "nav:tenant-overview",
  NAV_PLATFORM_ONBOARDING: "nav:platform-onboarding",
  NAV_HISTORICO_ATIVIDADES: "nav:historico-atividades",
  // Configuracoes da unidade (08/12/2026): dono altera; admin ve em modo leitura.
  NAV_CONFIGURACOES: "nav:configuracoes",
  PLANOS_CONTRATAR_RENOVAR: "planos:contratar_renovar",
  PLANOS_GERENCIAR: "planos:gerenciar",
  ALUNOS_ALTERAR_PLANO_COM_DEPENDENTES: "alunos:alterar_plano_com_dependentes",
  ALUNOS_ALTERAR_STATUS_VENCIMENTO: "alunos:alterar_status_vencimento",
  ALUNOS_EDITAR: "alunos:editar",
  MENSALIDADES_EMITIR_PADRAO: "mensalidades:emitir_padrao",
  MENSALIDADES_GERENCIAR: "mensalidades:gerenciar",
  MENSALIDADES_DESCONTO: "mensalidades:desconto",
  PLANO_CONTAS_GERENCIAR_REDE: "plano_contas:gerenciar_rede",
  PAGAMENTOS_REGISTRAR: "pagamentos:registrar",
  VENDAS_REGISTRAR: "vendas:registrar",
  // Leitura (22/12/2026): todos os papeis, menos o operador de acesso.
  VENDAS_VISUALIZAR: "vendas:visualizar",
  PRODUTOS_VISUALIZAR: "produtos:visualizar",
  PLANOS_VISUALIZAR: "planos:visualizar",
  // Relatorios de operacao (inadimplencia, ausentes, frequencia e vendas):
  // gestor, financeiro, admin e dono. Os financeiros exigem financeiro:acessar.
  RELATORIOS_VISUALIZAR: "relatorios:visualizar",
  // Estorno de venda (L04, DN-3): espelha as permissoes do backend, que valida
  // cada etapa no servidor.
  VENDAS_ESTORNO_SOLICITAR: "vendas:estorno_solicitar",
  VENDAS_ESTORNO_APROVAR: "vendas:estorno_aprovar",
  VENDAS_ESTORNO_REGISTRAR_AUTORIZACAO: "vendas:estorno_registrar_autorizacao",
  VENDAS_ESTORNO_EXECUTAR: "vendas:estorno_executar",
  // Estorno de pagamento do aluno (L04, sublote A).
  PAGAMENTOS_ESTORNO_SOLICITAR: "pagamentos:estorno_solicitar",
  PAGAMENTOS_ESTORNO_APROVAR: "pagamentos:estorno_aprovar",
  PAGAMENTOS_ESTORNO_REGISTRAR_AUTORIZACAO: "pagamentos:estorno_registrar_autorizacao",
  PAGAMENTOS_ESTORNO_EXECUTAR: "pagamentos:estorno_executar",
  PENDENCIAS_VER: "pendencias:ver",
  ALUNOS_CONTATO_REGISTRAR: "alunos:contato_registrar",
  // Cancelamento e trancamento (10/12/2026): recepcao pede, gestor aprova.
  ALUNOS_CONTRATO_SOLICITAR: "alunos:contrato_solicitar",
  ALUNOS_CONTRATO_APROVAR: "alunos:contrato_aprovar",
  CONTAS_BAIXA_ESTORNO_SOLICITAR: "contas:baixa_estorno_solicitar",
  CONTAS_BAIXA_ESTORNO_APROVAR: "contas:baixa_estorno_aprovar",
  CONTAS_BAIXA_ESTORNO_REGISTRAR_AUTORIZACAO: "contas:baixa_estorno_registrar_autorizacao",
  CONTAS_BAIXA_ESTORNO_EXECUTAR: "contas:baixa_estorno_executar",
  PRODUTOS_GERENCIAR: "produtos:gerenciar",
  USUARIOS_VISUALIZAR: "usuarios:visualizar",
  USUARIOS_CRIAR: "usuarios:criar",
  USUARIOS_ALTERAR_PAPEL: "usuarios:alterar_papel",
  USUARIOS_ALTERAR_STATUS: "usuarios:alterar_status",
  USUARIOS_ALTERAR_UNIDADES: "usuarios:alterar_unidades",
  LOGS_VISUALIZAR_TOTAL: "logs:visualizar_total",
  LOGS_VISUALIZAR_ESCOPO: "logs:visualizar_escopo",
  FINANCEIRO_VISUALIZAR: "financeiro:visualizar",
  // Fechamento mensal (L04 sublote D): dono e admin fecham; so o dono reabre.
  FECHAMENTO_FECHAR: "fechamento:fechar",
  FECHAMENTO_REABRIR: "fechamento:reabrir",
  // Caixa do turno (L04 sublote E).
  CAIXA_OPERAR: "caixa:operar",
  CAIXA_ENCERRAR_OUTROS: "caixa:encerrar_outros",
  CAIXA_CONFERIR: "caixa:conferir",
  // Correcao do meio registrado (L04 sublote F): financeiro, admin e dono.
  MEIO_CORRIGIR: "financeiro:corrigir_meio",
  TENANT_CONSOLIDADO_VISUALIZAR: "tenant:consolidado_visualizar",
  PLATFORM_ONBOARDING_GERENCIAR: "platform-onboarding:gerenciar",
  // Rotinas e copias do banco (22/12/2026): so a conta master.
  PLATFORM_ROTINAS: "platform:rotinas",
  // Central de integracoes, liberacao manual e unidades (22/12/2026).
  INTEGRACOES_GERENCIAR: "integracoes:gerenciar",
  INTEGRACOES_MONITORAR: "integracoes:monitorar",
  ACESSO_CREDENCIAIS_GERENCIAR: "acesso:credenciais_gerenciar",
  ACESSO_LIBERACAO_MANUAL: "acesso:liberacao_manual",
  MENSALIDADES_VISUALIZAR: "mensalidades:visualizar",
  UNIDADES_CRIAR: "unidades:criar",
});

const LEITURA_COMERCIAL = [UI_PERMISSIONS.MENSALIDADES_VISUALIZAR, UI_PERMISSIONS.VENDAS_VISUALIZAR, UI_PERMISSIONS.PRODUTOS_VISUALIZAR, UI_PERMISSIONS.PLANOS_VISUALIZAR];
const BALCAO = [UI_PERMISSIONS.ACESSO_LIBERACAO_MANUAL, UI_PERMISSIONS.INTEGRACOES_MONITORAR, UI_PERMISSIONS.ACESSO_CREDENCIAIS_GERENCIAR];

const ROLE_UI_PERMISSIONS = Object.freeze({
  // Conta master (16/12/2026): todas as permissoes.
  [ROLES.PLATFORM_ADMIN]: Object.values(UI_PERMISSIONS),
  [ROLES.OWNER]: Object.values(UI_PERMISSIONS).filter((permission) => ![
    UI_PERMISSIONS.NAV_PLATFORM_ONBOARDING,
    UI_PERMISSIONS.PLATFORM_ONBOARDING_GERENCIAR,
    UI_PERMISSIONS.PLATFORM_ROTINAS,
    UI_PERMISSIONS.LOGS_VISUALIZAR_TOTAL,
  ].includes(permission)),
  [ROLES.ADMIN]: Object.values(UI_PERMISSIONS).filter((permission) => ![
    UI_PERMISSIONS.FECHAMENTO_REABRIR,
    UI_PERMISSIONS.PLANOS_GERENCIAR,
    UI_PERMISSIONS.UNIDADES_CRIAR,
    UI_PERMISSIONS.PLANO_CONTAS_GERENCIAR_REDE,
    UI_PERMISSIONS.NAV_PLATFORM_ONBOARDING,
    UI_PERMISSIONS.PLATFORM_ONBOARDING_GERENCIAR,
    UI_PERMISSIONS.PLATFORM_ROTINAS,
    UI_PERMISSIONS.LOGS_VISUALIZAR_TOTAL,
  ].includes(permission)),
  [ROLES.GESTOR]: [
    ...LEITURA_COMERCIAL,
    ...BALCAO,
    UI_PERMISSIONS.RELATORIOS_VISUALIZAR,
    UI_PERMISSIONS.VENDAS_REGISTRAR,
    UI_PERMISSIONS.VENDAS_ESTORNO_SOLICITAR,
    UI_PERMISSIONS.VENDAS_ESTORNO_APROVAR,
    UI_PERMISSIONS.PAGAMENTOS_ESTORNO_SOLICITAR,
    UI_PERMISSIONS.PENDENCIAS_VER,
    UI_PERMISSIONS.ALUNOS_CONTATO_REGISTRAR,
    UI_PERMISSIONS.CAIXA_OPERAR,
    UI_PERMISSIONS.CAIXA_ENCERRAR_OUTROS,
    UI_PERMISSIONS.PRODUTOS_GERENCIAR,
    UI_PERMISSIONS.ALUNOS_ALTERAR_STATUS_VENCIMENTO,
    UI_PERMISSIONS.ALUNOS_CONTRATO_SOLICITAR,
    UI_PERMISSIONS.ALUNOS_CONTRATO_APROVAR,
    UI_PERMISSIONS.MENSALIDADES_DESCONTO,
    UI_PERMISSIONS.ALUNOS_EDITAR,
    UI_PERMISSIONS.MENSALIDADES_EMITIR_PADRAO,
    UI_PERMISSIONS.PAGAMENTOS_REGISTRAR,
    UI_PERMISSIONS.NAV_DASHBOARD,
    UI_PERMISSIONS.NAV_ALUNOS,
    UI_PERMISSIONS.NAV_PRODUTOS,
    UI_PERMISSIONS.NAV_VENDAS,
    UI_PERMISSIONS.NAV_PLANOS,
    UI_PERMISSIONS.NAV_ASSOCIACOES,
    UI_PERMISSIONS.ALUNOS_ALTERAR_PLANO_COM_DEPENDENTES,
  ],
  [ROLES.FINANCEIRO]: [
    ...LEITURA_COMERCIAL,
    UI_PERMISSIONS.RELATORIOS_VISUALIZAR,
    UI_PERMISSIONS.MENSALIDADES_DESCONTO,
    UI_PERMISSIONS.VENDAS_ESTORNO_SOLICITAR,
    UI_PERMISSIONS.VENDAS_ESTORNO_REGISTRAR_AUTORIZACAO,
    UI_PERMISSIONS.VENDAS_ESTORNO_EXECUTAR,
    UI_PERMISSIONS.PAGAMENTOS_ESTORNO_SOLICITAR,
    UI_PERMISSIONS.PAGAMENTOS_ESTORNO_REGISTRAR_AUTORIZACAO,
    UI_PERMISSIONS.PAGAMENTOS_ESTORNO_EXECUTAR,
    UI_PERMISSIONS.PENDENCIAS_VER,
    UI_PERMISSIONS.ALUNOS_CONTATO_REGISTRAR,
    UI_PERMISSIONS.CONTAS_BAIXA_ESTORNO_SOLICITAR,
    UI_PERMISSIONS.CONTAS_BAIXA_ESTORNO_REGISTRAR_AUTORIZACAO,
    UI_PERMISSIONS.CONTAS_BAIXA_ESTORNO_EXECUTAR,
    UI_PERMISSIONS.CAIXA_OPERAR,
    UI_PERMISSIONS.CAIXA_CONFERIR,
    UI_PERMISSIONS.MEIO_CORRIGIR,
    UI_PERMISSIONS.NAV_DASHBOARD,
    UI_PERMISSIONS.NAV_FINANCEIRO,
    UI_PERMISSIONS.FINANCEIRO_VISUALIZAR,
  ],
  [ROLES.RECEPCAO]: [
    ...LEITURA_COMERCIAL,
    ...BALCAO,
    UI_PERMISSIONS.ALUNOS_CONTRATO_SOLICITAR,
    UI_PERMISSIONS.VENDAS_REGISTRAR,
    UI_PERMISSIONS.VENDAS_ESTORNO_SOLICITAR,
    UI_PERMISSIONS.VENDAS_ESTORNO_REGISTRAR_AUTORIZACAO,
    UI_PERMISSIONS.VENDAS_ESTORNO_EXECUTAR,
    UI_PERMISSIONS.PAGAMENTOS_ESTORNO_SOLICITAR,
    UI_PERMISSIONS.PAGAMENTOS_ESTORNO_REGISTRAR_AUTORIZACAO,
    UI_PERMISSIONS.PENDENCIAS_VER,
    UI_PERMISSIONS.ALUNOS_CONTATO_REGISTRAR,
    UI_PERMISSIONS.CAIXA_OPERAR,
    UI_PERMISSIONS.ALUNOS_EDITAR,
    UI_PERMISSIONS.MENSALIDADES_EMITIR_PADRAO,
    UI_PERMISSIONS.PAGAMENTOS_REGISTRAR,
    UI_PERMISSIONS.NAV_DASHBOARD,
    UI_PERMISSIONS.NAV_ALUNOS,
    UI_PERMISSIONS.NAV_PRODUTOS,
    UI_PERMISSIONS.NAV_VENDAS,
    UI_PERMISSIONS.NAV_PLANOS,
    UI_PERMISSIONS.NAV_ASSOCIACOES,
  ],
  [ROLES.OPERADOR_ACESSO]: [
    UI_PERMISSIONS.ACESSO_LIBERACAO_MANUAL,
    UI_PERMISSIONS.INTEGRACOES_MONITORAR,
    UI_PERMISSIONS.NAV_DASHBOARD,
    UI_PERMISSIONS.NAV_ALUNOS,
  ],
});

export function roleHasUiPermission(role, permission) {
  return (ROLE_UI_PERMISSIONS[role] || []).includes(permission);
}

// Configuracoes da unidade: o dono e o admin da plataforma, que e a conta
// master (10/12/2026). Espelha podeConfigurarUnidade do backend.
export function podeConfigurarUnidade(user) {
  return user?.papel === ROLES.OWNER || user?.papel === ROLES.PLATFORM_ADMIN;
}

export function userHasUiPermission(user, permission) {
  return roleHasUiPermission(user?.papel, permission);
}

export function getRoleLabel(role) {
  const labels = {
    [ROLES.PLATFORM_ADMIN]: "Admin Plataforma",
    [ROLES.OWNER]: "Owner",
    [ROLES.ADMIN]: "Administrador",
    [ROLES.GESTOR]: "Gestor",
    [ROLES.FINANCEIRO]: "Financeiro",
    [ROLES.RECEPCAO]: "Recepção",
    [ROLES.OPERADOR_ACESSO]: "Operador de Acesso",
  };
  return labels[role] || "Operador";
}
