# Controles

Todos os comandos do Atlas Board. No app, `Ctrl+K` busca qualquer ação, ferramenta, terreno ou mapa, e **Atalhos** (no rodapé) mostra a lista de teclas.

[Voltar ao README](../README.md)

## Desenhar o mapa

| Ação | Como |
|---|---|
| Pintar | Botão esquerdo com Pincel (B), Borracha (E) ou Balde (G) |
| Escolher terreno | Painel à esquerda ou teclas 1 a 9 (os nove primeiros da lista) |
| Tamanho do pincel | Controle deslizante ou `[` e `]` (com Estrada e rio, mudam a largura) |
| Formas do pincel | Com Pincel ou Borracha, escolha **Linha**, **Retângulo** ou **Círculo** no painel e arraste de uma ponta à outra. **Cheio** pinta tudo; **Só a borda** usa o tamanho do pincel como grossura. Shift faz quadrado, círculo perfeito ou linha em ângulos certos |
| Estradas e rios | Estrada e rio (`C`): escolha **Estrada** ou **Rio** e arraste. O traço fica suave sozinho e não segue as células; Shift faz uma reta. **Largura no começo** e **Largura no fim** deixam um rio nascer fino e desaguar largo, e uma caneta com pressão também muda a largura. Clique num que já existe para mudar largura e piso, Alt + clique apaga. Ficam por cima do terreno, então o Pincel e a Borracha não mexem neles. Uma estrada desenhada sobre um rio passa por cima dele, também no 3D |
| Relevo | Ferramenta Relevo (`L`): subir, baixar, aplainar e suavizar com o pincel (`Alt` inverte subir e baixar). Aparece sombreado no 2D e com altura de verdade no 3D |
| Paredes e salas | Parede (W): arraste entre cantos de células; com Shift cria uma sala. No painel dá para escolher **Sala** ou **Sala redonda** e arrastar de um canto ao outro (Shift deixa quadrada ou em círculo perfeito) |
| Portas | Porta (D): clique numa borda de célula; clicar de novo volta a ser parede |
| Apagar parede ou porta | Alt + clique com Parede ou Porta |
| Objetos | Objeto (O): escolha no painel e clique; Shift solta sem encaixe |
| Espalhar objetos | Objeto (`O`) e **Espalhar**: arraste para encher o mapa de árvores, pedras ou destroços. Escolha uma mistura pronta (**Floresta**, **Pedras** ou **Destroços**) ou clique nos objetos para montar a sua, também com imagens próprias. **Quantidade** e o tamanho do pincel (`[` `]`) controlam o resultado, e passar de novo adensa. Cada objeto sai com tamanho e giro um pouco diferentes e desvia de água, estradas e paredes (dá para desligar). **Tirar** (ou Alt + arrastar) remove só os objetos da mistura, na camada em uso |
| Rótulos de texto | Rótulo (`X`): clique no mapa e escreva o nome de uma sala, rua ou região. **Tamanho** e **Rotação** ficam no painel (com Selecionar, `[` `]` e `R` também servem). Clique num rótulo para editar ou arraste para mover; Shift solta sem encaixe. Os jogadores também veem, mas só quando o centro do texto está fora da Névoa de guerra e, num mapa escuro, iluminado. Os rótulos saem nas exportações (oculte a camada **Rótulos** para tirá-los) e aparecem deitados no chão da vista 3D. Versões do app sem rótulos os apagam se salvarem o mapa |
| Imagem própria | Ferramenta Objeto (`O`) e **Importar imagem…** (PNG, WebP ou JPEG). A imagem fica guardada dentro do arquivo `.rpgmap` |
| Gerar mapa | Menu **Arquivo → Gerar**: masmorra, caverna, região, vila, taverna ou casa, a partir de uma semente. Vila, taverna e casa já saem com paredes, portas e móveis; o tamanho acompanha o do mapa (uma casa fica bem em 28 × 24, uma taverna em 36 × 30, uma vila em 60 × 40 ou mais). Vila, taverna e casa precisam de grid quadrado; a masmorra também funciona no hexagonal, com as paredes nas arestas dos hexágonos. Substitui terreno, estradas, rios, paredes e objetos (os tokens ficam) e dá para desfazer |
| Desfazer / refazer | Ctrl+Z / Ctrl+Shift+Z (ou Ctrl+Y) |

## Selecionar e navegar

| Ação | Como |
|---|---|
| Selecionar | Selecionar (V): clique e arraste para mover; R gira (Shift+R ao contrário), `[` `]` mudam o tamanho, Delete apaga, Esc solta |
| Selecionar uma área | Selecionar (V): arraste a partir de um espaço vazio. O painel mostra o que entrou (terreno, relevo, estradas e rios, paredes e portas, objetos, tokens, rótulos, notas e passagens), com filtro por tipo. Paredes, estradas e rios entram quando estão inteiros dentro da caixa. Arraste dentro da caixa para mover tudo junto; Shift + arrastar soma outra área; Ctrl+A pega o mapa todo; Delete apaga; Esc limpa |
| Copiar, colar e duplicar | Com algo selecionado (um item ou uma área), `Ctrl+C` copia e `Ctrl+V` mostra uma prévia que segue o mouse: clique para soltar, Shift + clique para soltar várias vezes, setas e Enter pelo teclado, Esc cancela. `Ctrl+D` faz os dois de uma vez. Vale entre mapas da campanha: copie, abra o outro mapa e cole. A área respeita o filtro do painel. Entre grid quadrado e hexagonal passam só os itens, sem terreno, relevo e paredes. A cópia de um token ganha o próximo número (Goblin 2, Goblin 3) |
| Espelhar e girar | Com uma área selecionada, `R` gira 90° (Shift+R ao contrário), `Shift+H` espelha na horizontal e `Shift+V` na vertical, ou use os botões do painel. Vale para terreno, relevo, paredes, portas, estradas e itens, respeitando o filtro do painel. No grid hexagonal o giro é de 60°. Também funciona com o que está sendo colado: para uma masmorra simétrica, selecione metade, `Ctrl+D`, `Shift+H` e clique. Os rótulos mudam de lugar, mas o texto nunca sai espelhado. Um objeto sozinho também espelha (`Shift+H`). Na vista 3D, os objetos com modelo aparecem girados, mas não espelhados. A névoa não acompanha. Versões do app sem este recurso abrem o mapa, mas mostram os objetos sem o espelho |
| Gerar só uma área | Com uma área de pelo menos 8 × 8 células selecionada, **Gerar nesta área…** cria uma masmorra (área retangular) ou uma caverna só ali. Troca o que está selecionado: terreno, objetos, estradas e as paredes de dentro. O resto do mapa, a parede no contorno da área, os tokens, a névoa e o relevo ficam. O que você desmarcar no painel não é apagado. `Ctrl+Z` desfaz tudo de uma vez |
| Abrir e fechar portas | Selecionar (V): clique na porta |
| Mover o mapa | Botão direito ou do meio, Espaço + arrastar, ferramenta Mover (H). Pelo teclado, as setas quando o foco está fora do mapa ou com a ferramenta Mover, e `Ctrl`+setas com o foco no mapa |
| Zoom | Roda do mouse, pinça no trackpad, `+` e `-`; `0` enquadra o mapa |
| Régua | Régua (M): arraste de uma célula a outra; Esc apaga |
| Áreas de efeito | Na Régua, escolha **Cone**, **Círculo**, **Linha** ou **Quadrado** e arraste da origem até a ponta. O mapa pinta as células atingidas, marca os tokens dentro e mostra o tamanho em metros e pés; o painel lista os nomes. O círculo começa no canto ou no centro da célula, o que estiver mais perto do clique. Cone e linha não atingem a célula de origem. Paredes e portas fechadas seguram a área: só é atingido o que a origem alcança em linha reta, e o contorno mais leve mostra o alcance inteiro. Se ela começar em cima de uma parede, vale o lado para onde você arrastar. Os jogadores veem a área do mestre enquanto ela estiver no mapa (desligue em **Mostrar aos jogadores**), sem revelar tokens nem paredes escondidos pela névoa ou pelo escuro; ali aparece só o contorno. Também aparece na vista 3D, com as áreas dos jogadores |
| Camadas | Aba Camadas: olho oculta (só para você), cadeado trava |
| Camadas de objetos e de terreno | Aba Camadas, **Nova camada de objetos** ou **Nova camada de terreno** (até 20 por mapa). Clique no nome para trabalhar nela: pincel, borracha, balde e objetos novos vão para a camada **em uso**. Duplo clique renomeia, e o menu **⋯** muda a ordem e apaga. A **opacidade** vale também para os jogadores e nas exportações; o nome só você vê. Para levar um objeto a outra camada, selecione-o e troque a **Camada** nas opções. Na vista 3D os objetos ficam sempre opacos e somem só com opacidade 0. Versões do app sem camadas livres abrem o mapa, mas juntam os objetos numa camada só e perdem o terreno das outras se salvarem |
| Ver em 3D | Botão **3D**: paredes com altura (baixa, média ou alta), portas, árvores, móveis, pedras e outros objetos com modelos 3D, água afundada e tokens como miniaturas (**Com corpo**, com o personagem em pé, ou **Peão**, com o retrato; tokens com imagem própria ficam sempre no peão). Arraste para girar, botão direito move, roda aproxima. Os rótulos ficam no chão e viram para quem olha; as áreas de efeito da Régua e as dos jogadores aparecem ao vivo (para mudar a sua, volte ao 2D). Só o mestre abre a vista 3D, e ela mostra tudo, inclusive o que está na Névoa de guerra. `Esc` ou **Voltar ao 2D** fecha |

## Usar o mapa só com o teclado

`F6` leva o foco de uma área da tela para a outra, até o mapa (um clique no mapa também serve). As setas mostram o cursor na última célula usada e andam a partir dela; a câmera acompanha. O leitor de tela lê o que há em cada célula: terreno, altura, tokens, objetos, paredes, portas e névoa.

| Ação | Como |
|---|---|
| Andar | Setas. Com Parede (`W`) o cursor anda pelos cantos das células; com Porta (`D`), a seta escolhe o lado da célula e, apertada de novo, passa para a célula seguinte |
| Usar a ferramenta | `Enter`. Com Pincel livre, Borracha, Névoa e Relevo, segure `Enter` e ande para pintar |
| Formas, paredes, estradas e régua | `Enter` no começo, setas até o fim e `Enter` de novo. `Shift`+setas no meio do gesto faz o mesmo que Shift com o mouse. `Esc` cancela |
| Selecionar um item | Com Selecionar (`V`), `Enter` em cima dele. Numa célula sem item, `Enter` abre ou fecha a porta da borda |
| Selecionar uma área | `Shift`+setas, com qualquer ferramenta |
| Mover o que está selecionado | `Enter` em cima dele levanta, setas movem, `Enter` solta, `Esc` devolve |
| Apagar parede ou porta | `Alt`+`Enter`, de preferência com Porta, que marca o lado certo |
| Voltar ao painel | `Tab` ou `F6` |

## Toque (tablet e celular)

| Gesto | O que faz |
|---|---|
| Um dedo | Usa a ferramenta escolhida. Com **Selecionar**, arrasta um item; num espaço vazio, move o mapa |
| Dois dedos | Movem o mapa e dão zoom, com qualquer ferramenta. O que o primeiro dedo tiver começado a desenhar é desfeito |
| Segurar e arrastar | Com **Selecionar**, seleciona uma área, mesmo começando em cima de um item. Um anel aparece em volta do dedo quando já dá para arrastar |
| Segurar num item | Com **Selecionar**, abre o menu do item: girar (objetos e rótulos), duplicar, copiar e apagar. Dentro de uma área selecionada, o menu vale para a área toda. Num espaço vazio, aparece **Colar aqui** se houver algo copiado |

## Modo tablet do mestre

Liga sozinho em tela de toque (tablet) e fica desligado com mouse. Para ligar ou desligar: **Mesa ao vivo → Ligar modo tablet** / **Sair do modo tablet** (a escolha fica guardada). No celular não existe, porque ele já tem barra embaixo.

| Ação | Como |
|---|---|
| Ferramentas da mesa | Barra embaixo: **Selecionar**, **Névoa**, **Régua**, **Apontar**, **Iniciativa** e **Mais** |
| Ajustes rápidos | Acima da barra: cobrir ou revelar e tamanho do pincel (névoa), formato e **Limpar** (régua). **Ajustes**, ou tocar de novo na ferramenta, abre todas as opções |
| Apontar um lugar | **Apontar** e toque no mapa: o ponto aparece por alguns segundos na janela dos jogadores e na sala online. Só funciona no mapa em que os jogadores estão |
| Todas as ferramentas, Campanha, Camadas e Dados | **Mais** |

## Personagens, névoa, luz e notas

| Ação | Como |
|---|---|
| Tokens | Token (T): clique numa célula; nome e cor no painel com Selecionar |
| Modelos de token | Ferramenta Token (`T`): personagens e inimigos prontos de D&D 5e (criaturas do SRD 5.1) e de horror investigativo, com retrato, tamanho e ficha (PV, CA ou Defesa, Sanidade). Dano e cura rápidos no painel |
| Imagem própria no token | Selecione um token e use **Usar imagem própria…** (PNG, WebP ou JPEG). Vale no mapa, no 3D, na ficha e na iniciativa, e vai dentro do arquivo |
| Atacar um alvo | **⚔ Atacar** na ficha completa, ou os botões de ataque de quem está na vez, na aba **Iniciativa**. Escolha o alvo na lista ou no mapa: o app rola, compara com a CA ou Defesa e tira o PV ou a Sanidade. Ataque sem teste aceita vários alvos, com metade para quem passou na salvaguarda. **Desfazer** fica no aviso e no registro do combate |
| Condições com efeito | Na ficha completa: mudam as rolagens, a defesa e o deslocamento, tiram PV por rodada, têm duração e podem fazer perder a vez. **+ Efeito próprio** cria uma nova. Na aba **Iniciativa**, clique na condição para tirar |
| Confirmar o dano | Aba **Iniciativa**, **Confirmar cada dano antes de aplicar**: cada dano espera **Aplicar**, **Metade** ou **Ignorar**, e o valor pode ser mudado |
| Token novo | Na ferramenta Token, **Novo token** abre 3 passos: imagem (enviar, arrastar ou colar; setas e `+`/`−` enquadram pelo teclado), nome, tipo, tamanho e cor, e a ficha (em branco, de um modelo pronto ou copiada de outro token) |
| Meus tokens | Os tokens criados ficam na ferramenta Token para qualquer mapa. Sem conta, só neste navegador. Com conta, aparecem em qualquer aparelho em que você entrar e abrem também sem internet; **Guardar na conta** leva os que já estavam no navegador. Mudou o mesmo token em dois aparelhos sem internet? Ficam os dois. Ao sair da conta, eles somem deste navegador e voltam quando você entrar. Limite de 200 tokens e 30 MB por conta. O menu de cada um edita, duplica, exporta (`.rpgtoken`) e apaga; **Importar…** traz um `.rpgtoken`. Num token do mapa, **Guardar em Meus tokens** guarda uma cópia descansada |
| Personagens de jogador | Selecione um token e marque "Personagem de jogador": o que ele enxerga é revelado na névoa (paredes e portas fechadas bloqueiam) |
| Névoa de guerra | Névoa (N): Cobrir ou Revelar com o pincel, Alt inverte; botões Cobrir tudo e Revelar tudo |
| Luz e escuridão | Luz (`I`): escolha **Claro**, **Penumbra** ou **Escuro** para o mapa. Clique no mapa para pôr uma tocha, numa tocha ou fogueira para apagar ou acender, e num token para ele carregar uma tocha. Paredes e portas fechadas bloqueiam a luz. No escuro, os personagens só enxergam o que está iluminado, e inimigos fora da luz somem da tela dos jogadores. Mapas antigos abrem em Claro, como antes |
| Fonte de luz | Selecione um objeto ou token e marque **Emite luz**: dá para mudar o alcance e a cor |
| Chuva e névoa no ar | Efeitos (`F`): chuva **Fraca** ou **Forte** e névoa **Leve** ou **Densa**, juntas ou não. Ficam fora das salas fechadas por paredes e portas, a não ser que você marque **Também dentro das salas fechadas**. É só clima: quem esconde áreas dos jogadores é a Névoa de guerra. Também aparecem na vista 3D |
| Água em movimento | A água pintada no mapa se mexe sozinha. Para deixá-la parada, desmarque **Água em movimento** em Efeitos (`F`). Na vista 3D a água fica parada |
| Brilho de magia | Efeitos (`F`): clique no chão para pôr um círculo mágico, ou num objeto ou token para ele brilhar (de novo para apagar). Raio e cor no painel, também com Selecionar. Quem está escondido não brilha na tela dos jogadores. Na vista 3D, o brilho sobe do chão com faíscas |
| Som ambiente | Efeitos (`F`): escolha um dos 10 sons (chuva, taverna, caverna…) e o volume. Cada mapa tem o seu, e a troca de mapa troca o som aos poucos. O editor toca o som do mapa aberto; os jogadores ouvem o do mapa em que estão |
| Silenciar só neste aparelho | Botão de alto-falante, ao lado do zoom no editor e no canto da tela dos jogadores. Na sala online cada jogador também tem o próprio volume. A **Janela dos jogadores** começa muda, porque fica no mesmo computador do editor |
| Parar os efeitos | Aba Camadas, olho de **Efeitos animados** (só para você), ou **reduzir movimento** em Acessibilidade. Vale também na vista 3D |
| Visão no escuro | Selecione um personagem de jogador e preencha **Visão no escuro (células)**: até onde ele enxerga sem luz num mapa escuro |
| Notas do mestre | Nota (A): clique no mapa e escreva; só o mestre vê |

## Vários mapas

| Ação | Como |
|---|---|
| Mapas ligados | Aba Campanha, lista **Mapas da campanha**: **+ Adicionar mapa** cria outro mapa na mesma campanha. Clicar num mapa da lista abre só para você (os jogadores continuam onde estão); **Levar os jogadores para este mapa** muda a janela e a sala online deles |
| Passagens | Passagem (`P`): clique numa célula para criar uma escada, porta ou portal que leva a outro mapa. No painel escolha o destino (ou **+ Novo mapa…**, que já cria a passagem de volta) e use **Atravessar**: o mestre, a janela dos jogadores e a sala online vão para o outro mapa, enquadrando a passagem de volta, e os personagens de jogador vão junto. Só o mestre vê o marcador. A campanha inteira fica num `.rpgmap` só (com um mapa, o arquivo é igual ao de antes) |

## Mostrar aos jogadores

| Ação | Como |
|---|---|
| Janela dos jogadores | Menu **Mesa ao vivo → Janela dos jogadores**: abre uma janela só com o mapa e a névoa opaca, atualizada a cada edição (arraste para outro monitor ou TV) |
| Enquadrar os jogadores | Menu **Mesa ao vivo → Mostrar esta área**: a janela dos jogadores e a sala online passam a mostrar o que você está vendo. Depois disso, cada jogador da sala continua livre para mover a própria tela |
| Cartão de revelação | Menu **Mesa ao vivo → Cartão de revelação**: título, texto e/ou imagem em tela cheia na janela dos jogadores e na sala online. **Recolher** tira da tela. Cada jogador pode **Voltar ao mapa** (ou `Esc`) e **Ver o cartão** de novo. O cartão não é salvo no mapa |
| Sala online | Menu **Mesa ao vivo → Sala online**: abre uma sala com QR code e link. O jogador aponta a câmera do celular para o código ou abre o link em qualquer computador, diz o nome e espera. O mestre recebe o pedido na tela e escolhe **Aceitar** ou **Recusar**; só quem foi aceito vê o mapa ao vivo, com a névoa opaca. Notas do mestre e inimigos escondidos pela névoa não são enviados. **Remover** tira um jogador da sala. Usa o Realtime do Supabase, com tudo criptografado: quem só tem o link não consegue ler o mapa. Quem entra recebe o mapa inteiro; depois, cada edição manda só o que mudou |
| Jogadores movem o próprio token | Na sala online, cada jogador escolhe o seu personagem na aba **Personagem** (só aparecem tokens marcados como Personagem de jogador) e arrasta o token ou usa as setas do teclado; `Shift`+setas move o mapa. No celular, arraste com um dedo e aproxime com dois. Paredes, portas fechadas e a névoa barram o caminho. No mapa escuro dá para tatear uma célula por vez |
| Jogador vê a própria ficha | Na sala online, quem escolheu um personagem com ficha tem a aba **Ficha** (ou o botão **Minha ficha**): PV, defesa, condições, ataques, atributos e perícias, sempre iguais aos do mestre. Cada botão com dado rola na mesa, para todos verem, já com o efeito das condições. Só o mestre muda a ficha, e as notas dela não vão para os jogadores. Dos inimigos, vão só as condições e se estão caídos: PV, defesa e ataques não são enviados |
| Jogador ataca um alvo | Na aba **Ficha**, **⚔ Atacar** abre a lista de quem o personagem vê, do mais perto ao mais longe, e um traço no mapa mostra o escolhido. O app do mestre rola em nome do jogador, tira o PV ou espera a confirmação do mestre, e o resultado aparece na ficha e nos **Dados**. O jogador não vê o PV nem a CA do inimigo. Vale a qualquer momento, também fora da vez; o mestre pode **Desfazer**. Precisa que o mestre use a versão atual do app |
| Jogadores apontam e medem | Na sala online, os botões **Mover** (`H`), **Apontar** (`P`) e **Medir** (`M`) ficam no canto do mapa do jogador. Em **Apontar**, um clique ou toque marca o lugar por alguns segundos; se ele estiver fora da tela de alguém, aparece uma seta na borda. Em **Medir**, arraste de uma célula a outra, ou escolha cone, círculo, linha ou quadrado para desenhar uma área de efeito; `Esc` apaga, e a régua some sozinha 10 segundos depois. O mestre, os outros jogadores e a janela dos jogadores veem tudo com o nome e a cor de quem fez. O mestre só vê quando está com o mapa dos jogadores aberto. Se o mestre usa um app de desktop antigo, os botões não aparecem |
| Rolar com fórmulas | Na aba **Dados**, o campo livre soma vários dados e números (`2d6+1d4+3`) e aceita: `4d6kh3` / `4d6kl3` (fica com os maiores / menores), `4d6dl1` / `4d6dh1` (descarta os menores / maiores), `3d6!` (cada 6 explode e rola mais um dado), `3d6!>=5` (explode com 5 ou 6), `d20+5 vantagem` e `d20+5 desvantagem`. As mesmas fórmulas valem nos ataques da ficha. O valor com `!` explodiu; o riscado foi descartado |
| Controlar o movimento | Na janela **Sala online**, o mestre escolhe **Livre**, **Com aprovação** (cada pedido aparece no mapa com Permitir e Recusar) ou **Bloqueado**, e pode trocar o personagem de cada jogador. O movimento entra no desfazer do mestre (Ctrl+Z) quando o mapa dos jogadores é o que está aberto |

## Salvar, abrir e exportar

| Ação | Como |
|---|---|
| Primeiros passos | Na primeira abertura, o app pergunta como começar: mapa em branco, mapa gerado, exemplo pronto, arquivo ou nuvem. Para voltar a essa tela, menu **Arquivo → Primeiros passos** |
| Dicas das ferramentas | Na primeira vez que você usa cada ferramenta, uma dica curta aparece no canto do mapa. **Desligar dicas** para de mostrar; **Mostrar dicas das ferramentas**, em **Primeiros passos**, mostra todas de novo. Quem já tinha um mapa salvo começa com elas desligadas |
| Mapa de exemplo | Menu **Arquivo → Abrir mapa de exemplo**: uma estalagem com adega, personagens e névoa. Substitui o mapa atual, depois de confirmar |
| Salvar / abrir | Menu **Arquivo → Salvar** e **Abrir** (Ctrl+S / Ctrl+O), arquivo `.rpgmap`. O mapa também é salvo sozinho no navegador |
| Importar mapa pronto | Menu **Arquivo → Importar mapa pronto** (ou **Abrir**): mapas do Dungeondraft e de outros programas no formato Universal VTT (`.dd2vtt`, `.uvtt` ou `.df2vtt`), já com paredes, portas e luzes. Entra como um mapa novo na campanha; se só houver um mapa em branco, toma o lugar dele. As paredes já estão na imagem, então só o mestre vê uma linha azul sobre elas (na vista 3D elas sobem em pedra). O que você pintar com o Pincel cobre a imagem, e a Borracha a mostra de novo. Se a imagem já tem a iluminação pintada, o mapa entra como **Claro**. A imagem é reduzida para até 4096 px de lado |
| Usar sem internet | Só na versão web. Depois da primeira visita, o editor 2D abre sem internet no mesmo endereço e navegador, com os mapas salvos ali. Em **Arquivo → Usar sem internet**, **Baixar 3D e sons** guarda também a vista 3D completa e os sons ambientes (uns 20 MB), e **Instalar** (quando o navegador oferece) cria um ícone para abrir numa janela própria. Com internet, vem sempre a versão mais nova. Sala online, nuvem e conta precisam de internet; a **Janela dos jogadores** não. Limpar os dados do navegador apaga o app e os mapas guardados, então salve também o arquivo `.rpgmap` |
| Relatório de erro | Se algo falhar, **Arquivo → Copiar relatório de erro** copia um texto com a versão, o navegador e os últimos erros, para colar numa conversa. Nada é enviado sozinho, e o texto não leva nomes de mapas ou tokens, e-mail, senhas nem chaves |
| Exportar | Menu **Arquivo → Exportar**: imagem (PNG, WebP ou JPEG), arquivo de mesa virtual `.dd2vtt` (Universal VTT, com paredes, portas e luzes, abre no Foundry, Roll20, Owlbear Rodeo e outros) ou PDF em escala real dividido em folhas A4 (imprima em 100%). O WebP só aparece onde o navegador ou o sistema sabe gravar esse formato |
| Exportar só uma área | Arraste uma caixa com **Selecionar** (ou `Shift`+setas), abra **Exportar** e escolha **Só a seleção** em **Área**. **Só o que está na tela** usa o pedaço visível do mapa. Vale para imagem e PDF, sempre com células inteiras; uma área pequena sai mais nítida que o mapa inteiro. O `.dd2vtt` leva sempre o mapa inteiro |
| Exportar para os jogadores | Em **Exportar**, **Versão → Para os jogadores**: sai o que a janela dos jogadores mostra, com a névoa opaca e, em mapa escuro, a escuridão, sem notas, passagens nem inimigos escondidos. Desmarque **Incluir os tokens que eles veem** para mandar só o mapa. O olho da aba Camadas não vale aqui; para esconder uma camada dos jogadores, use opacidade 0. O arquivo termina em `-jogadores` |
| Nuvem | Menu **Arquivo → Nuvem**: salva o mapa no Supabase. Sem conta, funciona por link (a chave vai depois do `#`) e quem tem o link edita. Com conta, o mapa fica em seu nome, aparece em **Meus mapas** em qualquer computador e você escolhe quem abre: convidados por e-mail (só ver ou editar) e o acesso por link (desligado, ver ou editar; dá para gerar um link novo e matar o antigo). Mapas antigos continuam abrindo pelo link e podem ser guardados na conta. Limite de 8 MB por mapa. Tabelas e funções em `supabase/migrations` |
| Conta | Botão **Entrar** (opcional): e-mail e senha, ou entrar sem senha por um link enviado ao e-mail (Supabase Auth). O link de mapa sem chave (`?mapa=id`) pede login e vale para o dono e os convidados |
