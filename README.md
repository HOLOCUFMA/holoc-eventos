# HOLOC Eventos · v2.0.2

Plataforma oficial de eventos, credenciamento com QR Code, Coffee Break digital, sorteio auditável (CSPRNG + SHA-256) e emissão/validação pública de certificados do **HOLOC / UFMA**.

## Versão
- **`v2.0.2`** — Primeira versão conectada ao banco dedicado **`holoc-eventos`** (zero dados fictícios, Login Google real, moderação de eventos, QR Code + câmera + modo offline, certificados PDF A4 personalizáveis com assinatura no Cloudinary e contador mensal saudável de 50 eventos).

## Como atualizar no GitHub (`HOLOCUFMA/holoc-eventos`)
1. Substitua os arquivos antigos pelos arquivos desta pasta (pode remover `app.js`, `style.css` da raiz e `imagens/`).
2. A Vercel atualiza automaticamente `holoc-eventos.vercel.app`.
3. Faça seu **primeiro login com Google** no site publicado.
4. No Firebase Console (`holoc-eventos`), copie seu **UID** em **Authentication → Usuários** e crie em **Realtime Database → Dados**:
   - `roles/{SEU_UID}` = `"super_admin"`
