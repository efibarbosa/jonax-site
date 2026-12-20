# Cartão Fidelidade — Barbearia Jonax

## Como funciona para o cliente
1. Ele digita o WhatsApp em **Cartão fidelidade** (`index.html#fidelidade`) e vê os carimbos.
2. **Regra:** 4 cortes pagos carimbados → o **5º corte é grátis** (slot de presente no cartão).
   Para mudar para 5 pagos + 1 grátis, troque `PAID_BEFORE_FREE` no topo de `fidelidade.js` (4 → 5).
3. **Lembrete dos 7 dias:** a partir do último carimbo (ou da data que o próprio cliente informa),
   o cartão mostra "faltam X dias / é hoje / já cresceu há X dias", com barra de crescimento do disfarce.
   Se o retorno cair no domingo, vai para a segunda (a barbearia fecha domingo).

## Como o barbeiro usa (Admin)
1. Abra `admin.html`, entre logado.
2. Em **“Cartão fidelidade — carimbar e lembrar”**, informe nome, WhatsApp, data do corte e tipo:
   - **Corte pago** = 1 carimbo no ciclo.
   - **Corte grátis (prêmio)** = só no dia em que ele usar o prêmio; recomeça o ciclo.
3. Em **“Precisam de lembrete (7 dias)”** aparecem quem já passou dos 7 dias ou volta em até 2 dias,
   **exceto quem já tem horário futuro marcado**. Um toque em **“Chamar no WhatsApp”** abre a conversa
   com a mensagem pronta (nome, dias desde o corte, link de agendamento e aviso do corte grátis, se tiver).

## Notificações — o que é real e o que não é
| Canal | Como funciona |
|---|---|
| Aviso no site (banner + cartão) | Sim — aparece quando o cliente abre o site e digita o telefone. |
| Notificação do navegador | Sim **com o site aberto** (botão “Ativar aviso neste navegador”). Com o site fechado, navegador comum **não** entrega sem servidor push (VAPID/Service Worker). |
| Lembrete no calendário (.ics) | Sim — botão “Lembrar no celular” baixa um `.ics` com alarme para o dia do retorno, mesmo com o site fechado. |
| WhatsApp 1-toque do Admin | Sim — é você quem envia; é o canal que realmente chega no celular fechado, sem custo. |
| WhatsApp 100% automático | **Não** nesta versão. Exige API paga (WhatsApp Business Cloud / Twilio) + número verificado. A estrutura (`buildClientWhatsAppLink` em `fidelidade.js`) é o ponto de partida. |

## Instalação (obrigatório para carimbo aparecer no celular do cliente)
1. Supabase Dashboard → SQL Editor → New query.
2. Cole e rode **`fidelidade-setup.sql`** (ou a seção 7 de `supabase-setup.sql`).
3. Sem isso, o Admin salva o carimbo só no navegador do barbeiro (backup local) e avisa na tela.

## Arquivos
- `index.html` — seção `#fidelidade` + link no menu.
- `admin.html` — formulário de carimbo, lista de lembrete e carimbos recentes (dentro do painel logado).
- `fidelidade.js` — regras, cartão, lembrete 7 dias, calendário .ics, notificação do navegador e Admin.
- `fidelidade-setup.sql` — tabela `fidelidade_carimbos` + RPC `minhas_visitas(telefone)`.
- `styles.css` — estilos `.fid-*` no fim do arquivo.

## Privacidade (mesmo modelo do site atual)
O cliente só vê os carimbos do próprio telefone via `minhas_visitas`. Só o Admin logado grava/apaga
carimbos (RLS `admin_all_fidelidade`). Quem souber o número de alguém pode, como já acontece em
“Meus horários”, consultar os carimbos — não exponha a lista de clientes publicamente.
