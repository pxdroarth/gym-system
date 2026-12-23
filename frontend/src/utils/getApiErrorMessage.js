const FALLBACK_MESSAGE = "Não foi possível concluir a operação.";

export function getApiErrorMessage(error) {
  const responseData = error?.response?.data;
  // Erro do servidor: a API nao conta o detalhe; o codigo ajuda a achar no registro.
  if (error?.response?.status >= 500 && !responseData?.code) {
    const codigo = String(responseData?.correlation_id || "").slice(0, 8);
    return `Algo falhou no sistema. Tente de novo.${codigo ? ` Se continuar, informe o código ${codigo}.` : ""}`;
  }

  if (typeof responseData?.error === "string" && responseData.error.trim()) {
    return responseData.error;
  }

  if (typeof responseData?.message === "string" && responseData.message.trim()) {
    return responseData.message;
  }

  if (typeof error?.message === "string" && error.message.trim()) {
    return error.message;
  }

  return FALLBACK_MESSAGE;
}

export default getApiErrorMessage;
