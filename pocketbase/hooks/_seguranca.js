// pocketbase/hooks/_seguranca.js
// Biblioteca compartilhada de segurança para os hooks (JSVM — Goja).
// NÃO registra rotas: apenas exporta helpers usados por outros hooks.
//
// Contém:
//  1. exigirAdmin(e) — guarda de admin para rotas administrativas.
//  2. exigirStaff(e) — guarda para rotas internas (qualquer perfil).
//  3. checkRateLimit(req, chave, limite, janelaMs) — limitador por IP em memória.

// ---------------------------------------------------------------------------
// Guardas de autenticação/perfil
// ---------------------------------------------------------------------------

function perfilDoAuth(e) {
  var auth = e.auth
  if (!auth) return ''
  return String(auth.getString('perfil') || '').trim()
}

function isSuperuser(e) {
  if (typeof e.hasSuperuserAuth === 'function') {
    try {
      return !!e.hasSuperuserAuth()
    } catch (_) {
      /* fallback abaixo */
    }
  }
  return false
}

// Exige usuário autenticado com perfil 'admin' (ou superuser PocketBase).
// Retorna null se OK, ou um objeto { status, body } para responder com e.json.
function exigirAdmin(e) {
  var auth = e.auth
  if (!auth) {
    return {
      status: 401,
      body: { success: false, error: 'Acesso não autorizado. Faça login para continuar.' },
    }
  }
  var perfil = perfilDoAuth(e)
  if (perfil !== 'admin' && !isSuperuser(e)) {
    return {
      status: 403,
      body: {
        success: false,
        error: 'Permissão negada. Esta operação exige perfil administrador.',
      },
    }
  }
  return null
}

// Exige usuário autenticado com qualquer perfil interno.
function exigirStaff(e) {
  var auth = e.auth
  if (!auth) {
    return {
      status: 401,
      body: { success: false, error: 'Acesso não autorizado. Faça login para continuar.' },
    }
  }
  if (perfilDoAuth(e) === '' && !isSuperuser(e)) {
    return {
      status: 403,
      body: { success: false, error: 'Permissão negada. Perfil interno não configurado.' },
    }
  }
  return null
}

// ---------------------------------------------------------------------------
// Rate limiting em memória (por IP + rota)
// ---------------------------------------------------------------------------

var __rlBuckets = {}
var __rlLastSweep = 0

function __rlSweep(now) {
  if (now - __rlLastSweep < 30000) return
  __rlLastSweep = now
  var chaves = Object.keys(__rlBuckets)
  for (var i = 0; i < chaves.length; i++) {
    var b = __rlBuckets[chaves[i]]
    if (!b || b.resetAt <= now) {
      delete __rlBuckets[chaves[i]]
    }
  }
}

function __rlIp(req) {
  try {
    var h = req.getHeader('X-Forwarded-For') || ''
    if (h) {
      var first = String(h).split(',')[0]
      if (first && first.trim()) return first.trim()
    }
    var real = req.getHeader('X-Real-IP')
    if (real) return String(real).trim()
  } catch (_) {}
  try {
    return req.remoteAddr() || 'desconhecido'
  } catch (_) {
    return 'desconhecido'
  }
}

/**
 * Limitador por IP. Retorna true se a requisição está DENTRO do limite
 * (pode seguir); false se excedeu — o handler deve responder 429.
 *
 * @param {e.requestEvent} req evento da requisição (para extrair IP)
 * @param {string} rota identificador da rota (ex.: 'portal_identificar')
 * @param {number} limite máximo de requisições por janela
 * @param {number} janelaMs tamanho da janela em ms
 */
function checkRateLimit(req, rota, limite, janelaMs) {
  var now = Date.now()
  __rlSweep(now)

  var ip = __rlIp(req)
  var chave = rota + '|' + ip
  var bucket = __rlBuckets[chave]

  if (!bucket || bucket.resetAt <= now) {
    __rlBuckets[chave] = { count: 1, resetAt: now + janelaMs }
    return true
  }

  bucket.count++
  if (bucket.count > limite) {
    return false
  }
  return true
}

// Resposta 429 padronizada.
function resposta429(e, segundos) {
  try {
    e.response.Header().Set('Retry-After', String(segundos || 60))
  } catch (_) {}
  return e.json(429, {
    success: false,
    error:
      'Muitas requisições em pouco tempo. Aguarde ' +
      (segundos || 60) +
      ' segundos e tente novamente.',
  })
}
