# PlantAi

Aplicação web (PWA) para **guardar as tuas plantas, identificá-las por fotografia, tirar dúvidas com IA e partilhar com outros jardineiros**.

**Experimenta:** https://martimlourencoferreira2008-star.github.io/plantae/

Projeto de Prova de Aptidão Profissional (PAP) — Martim Ferreira, 12.º A, Informática e Sistemas, Colégio São José – Ramalhão, 2025/26. Orientador: António Appleton.

## O que faz
- **Jardim:** lista das tuas plantas, rega com barra de progresso, diário com fotografias e lembretes.
- **Explorar:** catálogo de 64 espécies (flores, plantas de interior, suculentas e aromáticas) com fotografias reais da Wikimedia, rega, luz e toxicidade.
- **Identificar:** tira ou escolhe uma fotografia e o Gemini identifica a planta ou diagnostica o problema, com confiança, alternativas e foto de referência.
- **Assistente:** conversa com IA que conhece o teu jardim e o tempo de hoje. As respostas aparecem formatadas (títulos, listas, negrito).
- **Comunidade:** publicações com texto e fotografia, gostos, comentários, edição e remoção das tuas próprias publicações e comentários.
- **Clima:** conselhos de rega com a meteorologia (Open-Meteo). Funciona com a localização do telemóvel **ou escrevendo a cidade**, para quando a localização está bloqueada (por exemplo no Android).
- **Conta:** email/palavra-passe e Google; modo escuro; funciona como app instalável e offline para o essencial.

## Tecnologia
HTML, CSS e JavaScript (módulos ES, sem build) · Firebase (Authentication, Firestore, AI Logic com Gemini, App Check) · Wikipédia/Wikimedia · Open-Meteo · GitHub Pages.

## Estrutura
```
index.html  styles.css  config.js  sw.js  manifest.webmanifest  icon.svg  firestore.rules
js/app.js         interface e lógica (jardim, explorar, identificar, assistente, perfil)
js/community.js   publicações, gostos e comentários
js/backend.js     motor Firebase e motor de demonstração
js/catalog.js     64 espécies             js/wiki.js   fotografias (Wikimedia)
js/lib.js         funções puras
```

## Modelo de dados (Firestore)
- `users/{uid}/plants/{plantId}` e `.../diary/{entryId}` — privados, só o dono lê e escreve.
- `posts/{postId}` (uid, author, text, photo, createdAt, editedAt, likes[], commentCount) e `posts/{postId}/comments/{commentId}` — visíveis para todos os utilizadores com sessão iniciada; só o autor edita ou apaga, qualquer pessoa pode pôr ou tirar o seu gosto, e o dono da publicação pode apagar comentários.

As regras estão em `firestore.rules` e têm de ser publicadas na consola do Firebase (Firestore › Regras).

## Modo demonstração
Com `config.js` sem configuração Firebase, a app corre localmente com dados no dispositivo e respostas de IA de exemplo (identificadas como tal). Para correr localmente: `python -m http.server 5173` e abre http://localhost:5173.

## Limitações conhecidas
- A identificação usa um modelo generalista (Gemini), não um classificador botânico: pode errar. A app mostra confiança e alternativas.
- Os lembretes só funcionam com a app aberta.
- As fotografias são guardadas como miniaturas dentro do Firestore, para evitar o plano pago do Cloud Storage.
- As publicações da Comunidade são visíveis para todos os utilizadores com conta.
