// Link de WhatsApp (wa.me): abre o WhatsApp Web/app já na conversa, com texto pré-preenchido.
// O envio continua manual: o vendedor revisa e aperta enviar no próprio WhatsApp.

/**
 * Normaliza um telefone brasileiro para o formato internacional só com dígitos
 * (55 + DDD + número). Retorna null se não parecer um telefone válido.
 */
export function normalizarTelefone(telefone) {
  if (!telefone) return null
  let digitos = String(telefone).replace(/\D/g, '')
  digitos = digitos.replace(/^0+/, '')

  // DDD + número (fixo 10 / celular 11 dígitos): acrescenta o país.
  if (digitos.length === 10 || digitos.length === 11) digitos = `55${digitos}`

  if (/^55\d{10,11}$/.test(digitos)) return digitos
  return null
}

export function montarLinkWhatsapp(telefone, mensagem = '') {
  const numero = normalizarTelefone(telefone)
  if (!numero) return null
  const texto = mensagem.trim()
  return texto
    ? `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`
    : `https://wa.me/${numero}`
}

export function mensagemPadraoReativacao({ nomeCliente, nomeVendedor } = {}) {
  const saudacao = nomeCliente ? `Olá, ${nomeCliente}! Tudo bem?` : 'Olá! Tudo bem?'
  const apresentacao = nomeVendedor ? ` Aqui é ${nomeVendedor}.` : ''
  return `${saudacao}${apresentacao} Faz um tempo que não conversamos e gostaria de saber como podemos ajudar vocês novamente.`
}
