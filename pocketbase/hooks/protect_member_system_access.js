// pb_hooks/protect_member_system_access.js
// Neutralizado: O modelo de acesso ao sistema foi desacoplado da coleção `members`.
// Usuários do sistema passam a ser cadastrados diretamente na coleção `users`
// com vínculo opcional ao associado (member_id / member_cpf).
// Este hook permanece como salvaguarda passiva sem bloquear requisições legítimas.
