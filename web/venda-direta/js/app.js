import { carregarConfigLoja, GATEWAY_CONFIG, CONFIG, API_ENDPOINTS, ELEMENTOS_CRITICOS } from './config.js';
import { fetchWithAuth } from './api.js';
import { 
    getCarrinho, setCarrinho, adicionarAoCarrinho, removerDoCarrinho,
    aumentarQuantidadeItem, diminuirQuantidadeItem, calcularTotalCarrinho,
    calcularTotalItens, calcularTotalPecas, limparCarrinho, atualizarIndicadoresCarrinho,
    atualizarBadgeProduto, aplicarDescontoItem, getAcrescimo, setAcrescimo,
    getDescontoGlobal, setDescontoGlobal, calcularSubtotalBruto, calcularTotalDescontosItens,
    calcularSubtotalAposDescontoItens, calcularValorDescontoGlobal,
    getPrecoVigente
} from './cart.js?v=20261008_v2';
import { carregarCarrinho, limparDadosLocaisPosSinc, carregarFormasPagamentoCache } from './storage.js?v=20261008_v2';
import { finalizarPedido } from './order.js';
import { carregarFormasPagamento } from './payment.js';
import { validarCPF, maskCPF, maskPhone, maskCEP, formatarMoeda, formatarQuantidade, formatarCPF, verificarElementosCriticos } from './utils.js';
import { mostrarModalPixEstatico, gerarComprovanteVenda } from './pix.js?v=20261202_v2'; // Importação do módulo de comprovante e pix
import { verificarAutenticacao, getColaboradorData } from './auth.js?v=20261008_v2'; // Importação do módulo de autenticação
import { buscarClientePorCpf, cadastrarCliente, getClienteAtual, setClienteAtual } from './customer.js'; // Importação do módulo de cliente
import { inicializarGerenciamentoMaquinetas } from './devices.js'; // Importação do gerenciamento de maquinetas

// Variáveis Globais
let produtos = [];
let produtosFiltrados = []; // Produtos filtrados pela busca
let colaboradorAtual = null;
let formasPagamento = [];
let usuarioData = null;
let clienteAtual = null; // Cliente para vendas parceladas
let categoriaSelecionada = 'todos'; // Categoria atual (todos = null na API)
let marcaSelecionada = ''; // Marca atual de busca (parcial)
let orcamentoIdAtual = null; // ✅ NOVO: Armazena ID do orçamento carregado
let modoVisualizacao = localStorage.getItem('venda_direta_view_mode') || 'cards'; // 'cards' | 'lista'

// Cache de páginas já carregadas (melhora performance)
const cacheProdutos = new Map();
let paginaAtual = 1;
let metadadosPaginacao = null;

// Disponibiliza CONFIG no window para compatibilidade com módulos que não usam import
window.CONFIG = CONFIG;

/// Inicialização
async function init() {
    try {
        console.log('[App] 🚀 Iniciando aplicação VENDA DIRETA...');
        
        // Verificar autenticação primeiro
        usuarioData = await verificarAutenticacao();
        if (!usuarioData) {
            console.error('[App] ❌ Falha na autenticação');
            return;
        }

        // ✅ MULTI-TENANCY: Define o ID da loja com base no usuário autenticado
        // Se for colaborador, usa o usuario_id do DONO da loja; caso contrário, usa o próprio ID
        const tenantId = usuarioData.colaborador
            ? usuarioData.colaborador.usuario_id
            : (usuarioData.usuario?.id || usuarioData.id);
        CONFIG.ID_USUARIO_LOJA = tenantId;
        window.CONFIG = CONFIG; // Mantém referência global sincronizada
        console.log('[App] 🏪 Tenant resolvido (venda-direta):', tenantId);

        // 🔒 DETECÇÃO DE TROCA DE LOJA (MULTI-TENANT ISOLATION)
        const previousTenantId = sessionStorage.getItem('venda_direta_tenant_ativo') 
                              || localStorage.getItem('venda_direta_last_tenant');
        if (previousTenantId && previousTenantId !== tenantId) {
            console.warn(`[App] ⚠️ Troca de loja detectada: anterior=${previousTenantId}, atual=${tenantId}. Isolando ambiente da nova loja.`);
            setCarrinho([], tenantId);
            cacheProdutos.clear();
        }
        sessionStorage.setItem('venda_direta_tenant_ativo', tenantId);
        localStorage.setItem('venda_direta_last_tenant', tenantId);

        verificarElementosCriticos(ELEMENTOS_CRITICOS);
        popularOpcoesParcelas();
        await carregarConfigLoja();
        aplicarConfiguracaoVendaAvulsa(CONFIG.VENDA_AVULSA_ATIVA);
        await carregarLogoEmpresa(); // Carrega logo da empresa
        await registrarServiceWorker();
        await carregarCarrinhoInicial(tenantId);
        // ✅ Carrega categorias e marcas antes dos produtos
        await carregarCategorias();
        await carregarMarcas();
        inicializarSelect2Filtros();
        await carregarProdutos();
        inicializarEventListeners();
        inicializarBuscaProdutos(); // Inicializa o filtro de busca
        inicializarGerenciamentoMaquinetas(); // Inicializa botões e formulários de Point
        configurarListenerServiceWorker();
        configurarListenerAuth(); // ✅ NOVO: Listener para falhas de autenticação

        // ✅ NOVO: Verifica se há orçamento para carregar no carrinho
        const urlParams = new URLSearchParams(window.location.search);
        const orcamentoId = urlParams.get('orcamento_id');
        if (orcamentoId) {
            await carregarOrcamentoNoCarrinho(orcamentoId);
            // Remove o parâmetro da URL para evitar recarregamento ao dar refresh (pós-venda)
            window.history.replaceState({}, document.title, window.location.pathname);
        }
        
        // Exibir botão de maquinetas se Mercado Pago estiver habilitado
        const btnMaquinetas = document.getElementById('btn-gerenciar-maquinetas');
        if (btnMaquinetas && GATEWAY_CONFIG.habilitado && GATEWAY_CONFIG.gateway === 'mercadopago') {
            btnMaquinetas.classList.remove('hidden');
        }

        // Exibir botão de configuração de aparência apenas para o Administrador/Dono da Loja
        const btnAparencia = document.getElementById('btn-configuracao-aparencia');
        if (btnAparencia && (!usuarioData || !usuarioData.colaborador)) {
            btnAparencia.classList.remove('hidden');
        }
        
        // ✅ Verifica se há comprovante para exibir após reload
        verificarComprovantePosReload();
        atualizarBadgeCarrinho();
        atualizarBadgeSincronizacao(); // ✅ NOVO: Atualiza badge de sincronização no início
        inicializarMonitoramentoRede();
        
        console.log('[App] ✅ Aplicação inicializada!');
    } catch (error) {
        console.error('[App] ❌ Erro na inicialização:', error);
    }
}

// Carregar Logo da Empresa
async function carregarLogoEmpresa() {
    try {
        console.log('[App] 🖼️ Carregando logo da empresa...');
        const logoImg = document.getElementById('logo-empresa');
        if (!logoImg) {
            console.warn('[App] ⚠️ Elemento logo-empresa não encontrado no DOM');
            return;
        }
        
        const response = await fetchWithAuth(`${API_ENDPOINTS.USUARIO_DADOS_LOJA}?usuario_id=${CONFIG.ID_USUARIO_LOJA}`);
        console.log('[App] 📡 Resposta da API dados-loja:', response.status);
        
        if (response.ok) {
            const dadosLoja = await response.json();
            window.dadosLojaAtual = dadosLoja;
            console.log('[App] 📋 Dados da loja recebidos:', { 
                tem_logo_path: !!dadosLoja.logo_path, 
                logo_path: dadosLoja.logo_path 
            });
            
            // ✅ APLICA APARÊNCIA DINÂMICA
            if (dadosLoja.aparencia) {
                aplicarAparenciaDinamica(dadosLoja.aparencia);
            }
            
            if (dadosLoja.logo_path) {
                let logoUrl = dadosLoja.logo_path.trim();
                
                // Se não for URL completa (http:// ou https://), precisa construir a URL completa
                if (!logoUrl.match(/^https?:\/\//)) {
                    // Remove barra inicial se houver
                    logoUrl = logoUrl.replace(/^\//, '');
                    
                    // Garante que CONFIG.URL_BASE_WEB está definido
                    if (!CONFIG || !CONFIG.URL_BASE_WEB) {
                        console.error('[App] ⚠️ CONFIG.URL_BASE_WEB não está definido!');
                        // Fallback: usa window.location
                        const baseUrl = window.location.origin + window.location.pathname.split('/').slice(0, -1).join('/');
                        logoUrl = baseUrl + '/' + logoUrl;
                    } else {
                        // Remove barra final do URL_BASE_WEB se houver
                        const baseUrl = CONFIG.URL_BASE_WEB.replace(/\/$/, '');
                        logoUrl = baseUrl + '/' + logoUrl;
                    }
                }
                
                console.log('[App] 🔗 URL da logo construída:', logoUrl);
                
                // Remove o onerror que esconde a imagem
                logoImg.onerror = function() {
                    console.warn('[App] ⚠️ Erro ao carregar imagem da logo:', logoUrl);
                    this.style.display = 'none';
                };
                
                // Adiciona onload para confirmar que carregou
                logoImg.onload = function() {
                    console.log('[App] ✅ Logo carregada com sucesso!');
                    this.classList.remove('hidden');
                };
                
                logoImg.src = logoUrl;
                logoImg.classList.remove('hidden'); // Remove hidden imediatamente
            } else {
                console.log('[App] ℹ️ Logo não configurada para esta loja');
            }
        } else {
            console.warn('[App] ⚠️ Erro ao buscar dados da loja. Status:', response.status);
        }
    } catch (error) {
        console.error('[App] ❌ Erro ao carregar logo da empresa:', error);
    }
}

// Aplicar Aparência Dinâmica na SPA (Cores baseadas no tema)
function aplicarAparenciaDinamica(aparencia) {
    if (!aparencia || !aparencia.escala_cores) {
        console.log('[App] 🎨 Sem dados de aparência customizada. Usando cores padrão.');
        return;
    }
    
    console.log('[App] 🎨 Aplicando tema de cores dinâmico:', aparencia.tema);
    
    let styleEl = document.getElementById('dynamic-theme-vars');
    if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = 'dynamic-theme-vars';
        document.head.appendChild(styleEl);
    }
    
    let cssRule = ':root {\n';
    Object.entries(aparencia.escala_cores).forEach(([peso, hex]) => {
        cssRule += `  --brand-${peso}: ${hex};\n`;
    });
    cssRule += '}';
    styleEl.innerHTML = cssRule;
}

// ✅ NOVO: Listener de Autenticação
function configurarListenerAuth() {
    window.addEventListener('auth:unauthorized', async (event) => {
        console.warn('[App] 🔐 Sessão expirada ou inválida. Redirecionando para login...', event.detail);
        
        const { limparDadosUsuario } = await import('./auth.js');
        // Pequeno delay para o usuário ver o aviso se houver
        setTimeout(() => {
            limparDadosUsuario();
        }, 1000);
    });
}

// Service Worker Registration
async function registrarServiceWorker() {
    if ('serviceWorker' in navigator) {
        try {
            let jaRecarregouPorSw = false;
            navigator.serviceWorker.addEventListener('controllerchange', () => {
                if (jaRecarregouPorSw) return;
                jaRecarregouPorSw = true;
                window.location.reload();
            });

            const swBase = CONFIG.URL_BASE_WEB === '/' ? '' : CONFIG.URL_BASE_WEB.replace(/\/$/, '');
            const registration = await navigator.serviceWorker.register(`${swBase}/venda-direta/sw.js`, {
                updateViaCache: 'none'
            });
            registration.update().catch(() => {});

            registration.addEventListener('updatefound', () => {
                const newWorker = registration.installing;
                if (!newWorker) return;
                newWorker.addEventListener('statechange', () => {
                    if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                        newWorker.postMessage({ type: 'SKIP_WAITING' });
                    }
                });
            });
        } catch (error) {
            console.warn('[SW] ⚠️ Erro ao registrar Service Worker:', error);
        }
    }
}

function configurarListenerServiceWorker() {
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.addEventListener('message', async (event) => {
            const { type, pedido, error, total, sucesso, erros, id_local } = event.data;
            
            if (type === 'SYNC_SUCCESS') {
                console.log(`[App] ✅ Pedido sincronizado com sucesso: ${id_local}`);
                // Se for o último (ou único), limpa tudo
                const pedidosPendentes = await idbKeyval.get(CONFIG.STORAGE_KEYS?.PEDIDO_PENDENTE || 'pedido_pendente_venda_direta');
                if (!pedidosPendentes || pedidosPendentes.length === 0) {
                    await limparDadosLocaisPosSinc(CONFIG.ID_USUARIO_LOJA);
                    await carregarCarrinhoInicial(CONFIG.ID_USUARIO_LOJA);
                    atualizarBadgeCarrinho();
                    renderizarCarrinho();
                    fecharModal('modal-cliente-pedido');
                }
                atualizarBadgeSincronizacao();
            } else if (type === 'SYNC_PARTIAL_ERROR') {
                alert(`Sincronização concluída com avisos:\n${sucesso} enviados com sucesso.\n${erros} falharam.`);
                atualizarBadgeSincronizacao();
            } else if (type === 'SYNC_ERROR') {
                alert(`Erro ao enviar venda: ${error}`);
                atualizarBadgeSincronizacao();
            }
        });
    }
}

async function atualizarBadgeSincronizacao() {
    const badge = document.getElementById('contador-sincronizacao');
    if (!badge) return;

    try {
        const pedidos = await idbKeyval.get('pedido_pendente_venda_direta') || [];
        const count = Array.isArray(pedidos) ? pedidos.length : (pedidos ? 1 : 0);
        
        if (count > 0) {
            badge.textContent = count;
            badge.classList.remove('hidden');
            // Animação sutil para chamar atenção
            badge.classList.add('animate-pulse');
        } else {
            badge.classList.add('hidden');
            badge.classList.remove('animate-pulse');
        }
    } catch (err) {
        console.error('[App] Erro ao atualizar badge de sinc:', err);
    }
}

// Carrinho
async function carregarCarrinhoInicial(tenantId = null) {
    try {
        const idLoja = tenantId || CONFIG.ID_USUARIO_LOJA;
        const carrinhoSalvo = await carregarCarrinho(idLoja);
        setCarrinho(carrinhoSalvo, idLoja);
    } catch (error) {
        setCarrinho([], tenantId);
    }
}

function atualizarBadgeCarrinho() {
    const totalItens = calcularTotalItens();
    const badge = document.getElementById('contador-carrinho');
    const btnCarrinho = document.getElementById('btn-abrir-carrinho');
    if (badge) {
        badge.textContent = totalItens;
        badge.classList.toggle('hidden', totalItens === 0);
    }
    if (btnCarrinho) btnCarrinho.disabled = totalItens === 0;
}

function renderizarCarrinho() {
    const container = document.getElementById('itens-carrinho');
    const totalElement = document.getElementById('valor-total-carrinho');
    const totalItensFooter = document.getElementById('total-itens-footer');
    const btnFinalizar = document.getElementById('btn-finalizar-pedido');
    const btnLimpar = document.getElementById('btn-limpar-carrinho');
    
    // Atualiza identificação visual da loja no modal Meu Carrinho
    const subtituloCarrinho = document.getElementById('subtitulo-carrinho');
    if (subtituloCarrinho) {
        const nomeLoja = window.dadosLojaAtual?.razao_social || window.dadosLojaAtual?.nome_fantasia || '';
        subtituloCarrinho.textContent = nomeLoja ? `Revise seus itens • ${nomeLoja}` : 'Revise seus itens';
    }

    const carrinho = getCarrinho();
    
    if (carrinho.length === 0) {
        if (container) container.innerHTML = '<p id="carrinho-vazio-msg" class="text-center text-gray-500 py-8">Seu carrinho nesta loja está vazio</p>';
        if (btnFinalizar) btnFinalizar.disabled = true;
        if (btnLimpar) btnLimpar.classList.add('hidden');
        if (totalElement) totalElement.textContent = 'R$ 0,00';
        if (totalItensFooter) totalItensFooter.textContent = '0';
        return;
    }
    
    if (btnFinalizar) btnFinalizar.disabled = false;
    if (btnLimpar) btnLimpar.classList.remove('hidden');
    
    container.innerHTML = carrinho.map((item, index) => {
        let urlImagem = 'https://dummyimage.com/100x100/cccccc/ffffff.png&text=Sem+Imagem';
        if (item.fotos && item.fotos.length > 0 && item.fotos[0].arquivo_path) {
            // Remove barra inicial se existir e constrói URL correta
            const arquivoPath = item.fotos[0].arquivo_path.replace(/^\//, '');
            // Garante que URL_BASE_WEB não termine com / e arquivoPath não comece com /
            const baseUrl = CONFIG.URL_BASE_WEB.replace(/\/$/, '');
            urlImagem = `${baseUrl}/${arquivoPath}`;
        }
        // ✅ CORREÇÃO: Usar preço promocional se disponível
        const precoUnitario = item.preco_final || item.preco_venda_sugerido;
        const subtotal = precoUnitario * item.quantidade;
        let valorDesconto = 0;
        if (item.descontoValor > 0) {
            valorDesconto = item.descontoValor;
        } else if (item.descontoPercentual > 0) {
            valorDesconto = subtotal * (item.descontoPercentual / 100);
        }
        const totalItem = Math.max(0, subtotal - valorDesconto);
        const emPromocao = item.em_promocao || false;
        const temAjusteVolume = item.preco_final > item.preco_venda_sugerido;

        return `
        <div class="cart-item">
            <button onclick="removerItem(${index})" class="cart-item-remove" title="Remover item">✖</button>
            <div class="cart-item-container">
                <img src="${urlImagem}" alt="${item.nome}" class="cart-item-image">
                <div class="cart-item-info">
                    <h3 class="cart-item-name">${item.nome}${emPromocao ? ' <span class="text-xs bg-red-100 text-red-800 px-2 py-0.5 rounded">PROMOÇÃO</span>' : ''}</h3>
                    <p class="cart-item-price ${temAjusteVolume ? 'text-orange-600 font-bold' : ''}">
                        ${formatarMoeda(precoUnitario)} un.
                        ${(emPromocao || temAjusteVolume) && item.preco_venda_sugerido ? ` <span class="text-xs text-gray-500 line-through">${formatarMoeda(item.preco_venda_sugerido)}</span>` : ''}
                        ${temAjusteVolume ? '<span class="text-[10px] block text-orange-500 mt-[-2px]">Ajuste p/ baixo volume</span>' : ''}
                    </p>
                    <div class="cart-item-controls">
                        <button onclick="diminuirQtd('${item.id}')" class="qty-btn">−</button>
                        <span class="qty-value">${formatarQuantidade(item.quantidade, item.venda_fracionada)}</span>
                        <button onclick="aumentarQtd('${item.id}')" class="qty-btn">+</button>
                    </div>
                    
                    <!-- Área de Desconto -->
                    <div class="mt-2 p-2 ${item.isFilteredScale ? 'bg-brand-50 border border-brand-100' : 'bg-gray-50'} rounded text-sm">
                        <div class="flex items-center justify-between mb-1">
                            <label class="text-xs ${item.isFilteredScale ? 'text-brand-700 font-bold' : 'text-gray-500'}">
                                ${item.isFilteredScale ? '✨ Desconto Volume:' : 'Desconto:'}
                            </label>
                            <select onchange="alterarTipoDesconto('${item.id}', this.value)" class="text-xs border rounded p-0.5 bg-white">
                                <option value="valor" ${item.descontoValor > 0 ? 'selected' : ''}>R$</option>
                                <option value="porcentagem" ${item.descontoPercentual > 0 ? 'selected' : ''}>%</option>
                            </select>
                        </div>
                        <input type="tel" 
                            value="${(item.descontoValor > 0 ? item.descontoValor : (item.descontoPercentual || 0)).toLocaleString('pt-BR', {minimumFractionDigits: 2})}" 
                            data-desconto-item="${item.id}"
                            oninput="formatarEntradaDesconto(this)"
                            onchange="aplicarDesconto('${item.id}', this.value)" 
                            class="w-full border rounded p-1 text-right text-xs ${item.isFilteredScale ? 'bg-brand-100 border-brand-300 font-bold text-brand-800' : ''}" 
                            placeholder="0,00"
                            ${item.isFilteredScale ? 'title="Desconto aplicado automaticamente pelo volume"' : ''}>
                    </div>

                    <div class="cart-item-total mt-2">
                        <p class="cart-item-subtotal">Total</p>
                        <div class="text-right">
                            ${valorDesconto > 0 ? `<span class="text-xs text-red-500 line-through block">${formatarMoeda(subtotal)}</span>` : ''}
                            <p class="cart-item-total-price">${formatarMoeda(totalItem)}</p>
                        </div>
                    </div>
                </div>
            </div>
        </div>`;
    }).join('');
    
    // Atualiza lógica de desconto global no render
    const descontoGlobalAtual = getDescontoGlobal();
    const inputDescValor = document.getElementById('input-desconto-global-valor');
    const inputDescTipo = document.getElementById('input-desconto-global-tipo');
    const inputDescObs = document.getElementById('input-desconto-global-obs');

    if (inputDescValor && descontoGlobalAtual.valor > 0) {
        if (document.activeElement !== inputDescValor) {
            inputDescValor.value = descontoGlobalAtual.tipo === 'porcentagem'
                ? descontoGlobalAtual.valor.toString().replace('.', ',')
                : descontoGlobalAtual.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 });
        }
    }
    if (inputDescTipo) inputDescTipo.value = descontoGlobalAtual.tipo || 'valor';
    if (inputDescObs) inputDescObs.value = descontoGlobalAtual.observacao || '';

    // Atualiza lógica de acréscimo no render
    const acrescimoAtual = getAcrescimo();
    const inputValor = document.getElementById('input-acrescimo-valor');
    const inputTipo = document.getElementById('input-acrescimo-tipo');
    const inputObs = document.getElementById('input-acrescimo-obs');

    if (inputValor && acrescimoAtual.valor > 0) {
        // Se já tem valor setado (redraw), restaura
        if (document.activeElement !== inputValor) {
             inputValor.value = acrescimoAtual.valor.toLocaleString('pt-BR', {minimumFractionDigits: 2});
        }
    }
    if (inputTipo) inputTipo.value = acrescimoAtual.tipo;
    if (inputObs) inputObs.value = acrescimoAtual.observacao;

    // Atualiza linhas de resumo e Total
    atualizarLinhasResumoCarrinho();

    if (totalItensFooter) {
        const totalItens = calcularTotalItens();
        const totalPecas = calcularTotalPecas();
        totalItensFooter.innerHTML = `${totalItens} <span class="text-xs text-gray-500 font-normal">(${totalPecas} un.)</span>`;
    }
}

/**
 * Atualiza linhas detalhadas de Subtotal, Desconto Global e Acréscimo no modal do carrinho
 */
function atualizarLinhasResumoCarrinho() {
    const subtotalAposDescontoItens = calcularSubtotalAposDescontoItens();
    const valorDescGlobal = calcularValorDescontoGlobal();
    const acrescimo = getAcrescimo();
    const valAcrescimo = parseFloat(acrescimo.valor) || 0;
    const totalLiquido = calcularTotalCarrinho();

    const linhaSubtotal = document.getElementById('linha-subtotal-carrinho');
    const valorSubtotal = document.getElementById('valor-subtotal-carrinho');
    const linhaDescGlobal = document.getElementById('linha-desconto-global-carrinho');
    const valorDescGlobalEl = document.getElementById('valor-desconto-global-carrinho');
    const linhaAcrescimo = document.getElementById('linha-acrescimo-carrinho');
    const valorAcrescimoEl = document.getElementById('valor-acrescimo-carrinho');
    const totalElement = document.getElementById('valor-total-carrinho');

    const temAjustes = (valorDescGlobal > 0 || valAcrescimo > 0);

    if (linhaSubtotal && valorSubtotal) {
        if (temAjustes) {
            linhaSubtotal.classList.remove('hidden');
            valorSubtotal.textContent = formatarMoeda(subtotalAposDescontoItens);
        } else {
            linhaSubtotal.classList.add('hidden');
        }
    }

    if (linhaDescGlobal && valorDescGlobalEl) {
        if (valorDescGlobal > 0) {
            linhaDescGlobal.classList.remove('hidden');
            valorDescGlobalEl.textContent = `- ${formatarMoeda(valorDescGlobal)}`;
        } else {
            linhaDescGlobal.classList.add('hidden');
        }
    }

    if (linhaAcrescimo && valorAcrescimoEl) {
        if (valAcrescimo > 0) {
            linhaAcrescimo.classList.remove('hidden');
            valorAcrescimoEl.textContent = `+ ${formatarMoeda(valAcrescimo)}`;
        } else {
            linhaAcrescimo.classList.add('hidden');
        }
    }

    if (totalElement) {
        totalElement.textContent = formatarMoeda(totalLiquido);
    }
}

/**
 * Atualiza o bloco de resumo financeiro no modal "Finalizar Venda"
 * Sincroniza subtotal / desconto global / acréscimo / total a pagar
 * para que o usuário veja o valor correto antes de preencher os pagamentos.
 */
function atualizarResumoModalFinalizar() {
    const subtotalAposDescontoItens = calcularSubtotalAposDescontoItens();
    const valorDescGlobal = calcularValorDescontoGlobal();
    const acrescimo = getAcrescimo();
    const valAcrescimo = parseFloat(acrescimo.valor) || 0;
    const totalLiquido = calcularTotalCarrinho();
    const temAjustes = (valorDescGlobal > 0 || valAcrescimo > 0);

    // Subtotal
    const linhaSubtotalF = document.getElementById('linha-subtotal-finalizar');
    const valorSubtotalF = document.getElementById('valor-subtotal-finalizar');
    if (linhaSubtotalF && valorSubtotalF) {
        if (temAjustes) {
            linhaSubtotalF.classList.remove('hidden');
            valorSubtotalF.textContent = formatarMoeda(subtotalAposDescontoItens);
        } else {
            linhaSubtotalF.classList.add('hidden');
        }
    }

    // Desconto Global
    const linhaDescontoF = document.getElementById('linha-desconto-finalizar');
    const valorDescontoF = document.getElementById('valor-desconto-finalizar');
    if (linhaDescontoF && valorDescontoF) {
        if (valorDescGlobal > 0) {
            linhaDescontoF.classList.remove('hidden');
            valorDescontoF.textContent = `- ${formatarMoeda(valorDescGlobal)}`;
        } else {
            linhaDescontoF.classList.add('hidden');
        }
    }

    // Acréscimo
    const linhaAcrescimoF = document.getElementById('linha-acrescimo-finalizar');
    const valorAcrescimoF = document.getElementById('valor-acrescimo-finalizar');
    if (linhaAcrescimoF && valorAcrescimoF) {
        if (valAcrescimo > 0) {
            linhaAcrescimoF.classList.remove('hidden');
            valorAcrescimoF.textContent = `+ ${formatarMoeda(valAcrescimo)}`;
        } else {
            linhaAcrescimoF.classList.add('hidden');
        }
    }

    // Total Final
    const totalFinalizarEl = document.getElementById('valor-total-finalizar');
    if (totalFinalizarEl) {
        totalFinalizarEl.textContent = formatarMoeda(totalLiquido);
    }

    // Log para debug
    console.log('[App] 📊 Resumo Finalizar Venda:', {
        subtotal: subtotalAposDescontoItens,
        desconto_global: valorDescGlobal,
        acrescimo: valAcrescimo,
        total_liquido: totalLiquido
    });
}

// Funções globais para Desconto Global
window.toggleDescontoGlobal = function() {
    const container = document.getElementById('container-desconto-global');
    const seta = document.getElementById('seta-desconto-global');
    if (container) {
        container.classList.toggle('hidden');
        if (seta) seta.classList.toggle('rotate-180');
    }
};

window.atualizarDescontoGlobalInput = function() {
    const inputValor = document.getElementById('input-desconto-global-valor');
    const inputTipo = document.getElementById('input-desconto-global-tipo');
    const inputObs = document.getElementById('input-desconto-global-obs');
    
    if (inputValor) {
        let valorClean = inputValor.value.replace(/\./g, '').replace(',', '.');
        const tipo = inputTipo ? inputTipo.value : 'valor';
        const obs = inputObs ? inputObs.value : '';
        setDescontoGlobal(valorClean, tipo, obs);
        atualizarLinhasResumoCarrinho();
    }
};

// Funções globais para Acréscimo
window.toggleAcrescimos = function() {
    const container = document.getElementById('container-acrescimos');
    const seta = document.getElementById('seta-acrescimo');
    if (container) {
        container.classList.toggle('hidden');
        seta.classList.toggle('rotate-180');
    }
};

window.formatarMoedaInput = function(input) {
    let valor = input.value.replace(/\D/g, '');
    valor = (valor / 100).toFixed(2) + '';
    valor = valor.replace(".", ",");
    valor = valor.replace(/(\d)(?=(\d{3})+(?!\d))/g, "$1.");
    input.value = valor;
    
    // Atualiza estado global
    atualizarAcrescimoGlobal();
};

// Listener para inputs de acréscimo e desconto global
document.addEventListener('input', function(e) {
    if (e.target.id === 'input-desconto-global-valor') {
        const inputTipo = document.getElementById('input-desconto-global-tipo');
        if (inputTipo && inputTipo.value === 'valor') {
            // Máscara monetária
            let valor = e.target.value.replace(/\D/g, '');
            valor = (valor / 100).toFixed(2) + '';
            valor = valor.replace(".", ",");
            valor = valor.replace(/(\d)(?=(\d{3})+(?!\d))/g, "$1.");
            e.target.value = valor;
        }
        window.atualizarDescontoGlobalInput();
    }
});

document.addEventListener('change', function(e) {
    if (e.target.id === 'input-acrescimo-tipo' || e.target.id === 'input-acrescimo-obs') {
        atualizarAcrescimoGlobal();
    }
    if (e.target.id === 'input-desconto-global-tipo' || e.target.id === 'input-desconto-global-obs') {
        window.atualizarDescontoGlobalInput();
    }
});

function atualizarAcrescimoGlobal() {
    const inputValor = document.getElementById('input-acrescimo-valor');
    const inputTipo = document.getElementById('input-acrescimo-tipo');
    const inputObs = document.getElementById('input-acrescimo-obs');
    
    if (inputValor) {
        let valorClean = inputValor.value.replace(/\./g, '').replace(',', '.');
        setAcrescimo(valorClean, inputTipo.value, inputObs.value);
        atualizarLinhasResumoCarrinho();
    }
}

window.aumentarQtd = function(produtoId) {
    if (aumentarQuantidadeItem(produtoId)) { renderizarCarrinho(); atualizarBadgeCarrinho(); }
};
window.diminuirQtd = function(produtoId) {
    if (diminuirQuantidadeItem(produtoId)) { renderizarCarrinho(); atualizarBadgeCarrinho(); }
};
window.removerItem = function(index) {
    const produtoId = removerDoCarrinho(index);
    if (produtoId) { atualizarBadgeProduto(produtoId, false); renderizarCarrinho(); atualizarBadgeCarrinho(); }
};

window.aplicarDesconto = function(produtoId, valorFormatado) {
    const select = document.querySelector(`select[onchange^="alterarTipoDesconto('${produtoId}'"]`);
    const tipo = select ? select.value : 'valor';
    
    // Converte "1.234,56" ou "10,00" para float
    // Remove tudo que não é dígito, exceto a vírgula decimal
    let valorNumerico = 0;
    
    // Se for string vazia, é 0
    if (valorFormatado && typeof valorFormatado === 'string') {
        // Remove pontos de milhar e troca vírgula por ponto
        const limpo = valorFormatado.replace(/\./g, '').replace(',', '.');
        valorNumerico = parseFloat(limpo) || 0;
    } else {
        valorNumerico = parseFloat(valorFormatado) || 0;
    }

    if (aplicarDescontoItem(produtoId, tipo, valorNumerico)) {
        renderizarCarrinho();
    }
};

window.alterarTipoDesconto = function(produtoId, novoTipo) {
    // Apenas recalcula visualmente
    // Pega o input atual associado
    const input = document.querySelector(`input[data-desconto-item="${produtoId}"]`);
    if (input) {
        // Dispara a aplicação do desconto (que vai reler o tipo do select)
        window.aplicarDesconto(produtoId, input.value);
    }
};

window.formatarEntradaDesconto = function(input) {
    let valor = input.value.replace(/\D/g, ''); // Remove tudo que não é dígito
    
    // Se vazio, fica vazio ou 0,00
    if (valor === '') {
        input.value = '';
        return;
    }
    
    // Converte para centavos
    valor = (parseInt(valor) / 100).toFixed(2);
    
    // Formata para PT-BR
    valor = valor.replace('.', ',');
    
    // Adiciona separador de milhar se necessário (ex: 1.234,56)
    valor = valor.replace(/(\d)(?=(\d{3})+(?!\d))/g, '$1.');
    
    input.value = valor;
    
    // Opcional: já aplicar o desconto enquanto digita (pode ser pesado, melhor no onchange ou debounce)
    // Para UX imediata:
    // const produtoId = input.dataset.descontoItem;
    // if(produtoId) window.aplicarDesconto(produtoId, input.value);
};

// ==========================================================================
// CATEGORIAS
// ==========================================================================

async function carregarCategorias() {
    try {
        console.log('[App] 📂 Carregando categorias...');
        const response = await fetchWithAuth(`${API_ENDPOINTS.CATEGORIA}?usuario_id=${CONFIG.ID_USUARIO_LOJA}`);
        
        if (!response.ok) throw new Error('Falha ao carregar categorias');
        
        const data = await response.json();
        const categorias = data.data || [];
        
        const select = document.getElementById('select-categoria');
        if (!select) return;
        
        select.innerHTML = '<option value="todos">Todos os Grupos</option>';
        
        categorias.forEach(cat => {
            const opt = document.createElement('option');
            opt.value = cat.id;
            opt.textContent = cat.nome;
            select.appendChild(opt);
        });
        
        console.log(`[App] ✅ ${categorias.length} categorias carregadas`);
        
    } catch (error) {
        console.error('[App] ❌ Erro ao carregar categorias:', error);
    }
}

async function carregarMarcas() {
    try {
        console.log('[App] 📂 Carregando marcas...');
        const response = await fetchWithAuth(`${API_ENDPOINTS.PRODUTO_MARCAS}?usuario_id=${CONFIG.ID_USUARIO_LOJA}`);
        
        if (!response.ok) throw new Error('Falha ao carregar marcas');
        
        const data = await response.json();
        const marcas = data.data || [];
        
        const select = document.getElementById('select-marca');
        if (!select) return;
        
        select.innerHTML = '<option value="">Todas as Marcas</option>';
        
        marcas.forEach(marca => {
            const opt = document.createElement('option');
            opt.value = marca;
            opt.textContent = marca;
            select.appendChild(opt);
        });
        
        console.log(`[App] ✅ ${marcas.length} marcas carregadas`);
        
    } catch (error) {
        console.error('[App] ❌ Erro ao carregar marcas:', error);
    }
}

function inicializarSelect2Filtros() {
    // Inicializa Select2 para Categoria/Grupo
    $('#select-categoria').select2({
        placeholder: 'Todos os Grupos',
        allowClear: false
    }).on('change', async function() {
        categoriaSelecionada = $(this).val() || 'todos';
        const inputBusca = document.getElementById('busca-produto');
        const termoBusca = inputBusca ? inputBusca.value.trim() : '';
        await carregarProdutos(1, true, termoBusca);
    });

    // Inicializa Select2 para Marcas
    $('#select-marca').select2({
        placeholder: 'Todas as Marcas',
        allowClear: true
    }).on('change', async function() {
        marcaSelecionada = $(this).val() || '';
        const inputBusca = document.getElementById('busca-produto');
        const termoBusca = inputBusca ? inputBusca.value.trim() : '';
        await carregarProdutos(1, true, termoBusca);
    });
}

window.limparTodosFiltros = async function() {
    // 1. Limpa campo de busca de produto
    const inputBusca = document.getElementById('busca-produto');
    if (inputBusca) inputBusca.value = '';
    
    const btnLimparBusca = document.getElementById('btn-limpar-busca');
    if (btnLimparBusca) btnLimparBusca.classList.add('hidden');
    
    categoriaSelecionada = 'todos';
    marcaSelecionada = '';
    
    // 2. Temporariamente remove ouvintes para evitar chamadas duplas à API
    $('#select-categoria').off('change');
    $('#select-marca').off('change');
    
    // 3. Reseta visualmente os selects do Select2
    $('#select-categoria').val('todos').trigger('change');
    $('#select-marca').val('').trigger('change');
    
    // 4. Re-vincula os ouvintes de mudança
    $('#select-categoria').on('change', async function() {
        categoriaSelecionada = $(this).val() || 'todos';
        const inputB = document.getElementById('busca-produto');
        const termoB = inputB ? inputB.value.trim() : '';
        await carregarProdutos(1, true, termoB);
    });
    
    $('#select-marca').on('change', async function() {
        marcaSelecionada = $(this).val() || '';
        const inputB = document.getElementById('busca-produto');
        const termoB = inputB ? inputB.value.trim() : '';
        await carregarProdutos(1, true, termoB);
    });
    
    // 5. Executa uma única chamada de recarregamento
    await carregarProdutos(1, true, '');
    
    if (inputBusca) inputBusca.focus();
};

window.onload = function() {
    // Garante que o CSS de scrollbar seja aplicado se não carregou
    // (Opcional, mas styles.css já cuida disso)
};

// ==========================================================================
// PRODUTOS
// ==========================================================================

/**
 * Carrega uma página específica de produtos (paginação real)
 * @param {number} pagina - Número da página a carregar (padrão: 1)
 * @param {boolean} forcarRecarregar - Se true, ignora cache e recarrega
 * @param {string} termoBusca - Termo de busca opcional para filtrar produtos
 */
async function carregarProdutos(pagina = 1, forcarRecarregar = false, termoBusca = '') {
    try {
        // Para busca ou filtro de categoria ou marca, não usa cache
        const usarCache = !forcarRecarregar && !termoBusca && (categoriaSelecionada === 'todos' || !categoriaSelecionada) && !marcaSelecionada && cacheProdutos.has(pagina);
        
        if (usarCache) {
            console.log(`[App] 📦 Usando cache da página ${pagina}`);
            const dadosCache = cacheProdutos.get(pagina);
            produtos = dadosCache.produtos;
            produtosFiltrados = produtos;
            paginaAtual = pagina;
            metadadosPaginacao = dadosCache.metadados;
            renderizarProdutos(produtosFiltrados);
            atualizarControlesPaginacao();
            ocultarCarregando();
            return;
        }
        
        const catInfo = (categoriaSelecionada && categoriaSelecionada !== 'todos' ? `, categoria: ${categoriaSelecionada}` : '') + (marcaSelecionada ? `, marca: ${marcaSelecionada}` : '');
        console.log('[App] 📦 Carregando produtos (página', pagina, termoBusca ? `, busca: "${termoBusca}"` : '', catInfo, ')...');
        mostrarCarregando();
        
        // Constrói URL com parâmetros
        // ✅ UPDATE: Aumentado para 100 itens por página e expande variações (e suas fotos), fotos do pai e categoria
        let url = `${API_ENDPOINTS.PRODUTO}?usuario_id=${CONFIG.ID_USUARIO_LOJA}&page=${pagina}&per-page=100&expand=variacoes.fotos,fotos,categoria`;
        
        // Adiciona busca
        if (termoBusca && termoBusca.trim() !== '') {
            const temEspacoFinal = /\s$/.test(termoBusca);
            const termoLimpo = termoBusca.replace(/\s+/g, ' ').trimStart();
            const termoFinal = temEspacoFinal ? termoLimpo.trimEnd() + ' ' : termoLimpo.trimEnd();
            url += `&q=${encodeURIComponent(termoFinal)}`;
        }
        
        // Adiciona categoria
        if (categoriaSelecionada && categoriaSelecionada !== 'todos') {
            url += `&categoria_id=${categoriaSelecionada}`;
        }
 
        // Adiciona marca
        if (marcaSelecionada && marcaSelecionada.trim() !== '') {
            url += `&marca=${encodeURIComponent(marcaSelecionada.trim())}`;
        }
        const response = await fetchWithAuth(url);
        
        if (!response.ok) {
            throw new Error(`Erro ${response.status}: ${response.statusText}`);
        }
        
        const data = await response.json();
        
        // A API do Yii2 retorna um objeto com items, _links e _meta quando usa ActiveDataProvider
        let produtosPagina = [];
        let metadados = null;
        
        if (data.items && Array.isArray(data.items)) {
            // Formato paginado do Yii2
            produtosPagina = data.items;
            
            // Tenta diferentes formatos de metadados
            if (data._meta) {
                metadados = {
                    totalCount: data._meta.totalCount || data._meta.total || 0,
                    pageCount: data._meta.pageCount || Math.ceil((data._meta.totalCount || 0) / (data._meta.perPage || 100)) || 1,
                    currentPage: data._meta.currentPage || data._meta.page || pagina,
                    perPage: data._meta.perPage || data._meta.pageSize || 100
                };
            } else {
                // Fallback: calcula baseado nos items retornados
                const perPage = 100;
                const totalEstimado = produtosPagina.length < perPage 
                    ? (pagina - 1) * perPage + produtosPagina.length
                    : null;
                
                metadados = {
                    totalCount: totalEstimado || produtosPagina.length * pagina,
                    pageCount: totalEstimado ? Math.ceil(totalEstimado / perPage) : pagina + 1,
                    currentPage: pagina,
                    perPage: perPage
                };
                
                console.warn('[App] ⚠️ Metadados de paginação não encontrados. Usando estimativas:', metadados);
            }
        } else if (Array.isArray(data)) {
            // Formato direto (array) - fallback
            produtosPagina = data;
            metadados = {
                totalCount: data.length,
                pageCount: 1,
                currentPage: 1,
                perPage: data.length
            };
            console.warn('[App] ⚠️ Resposta não está paginada. Retornou array direto com', data.length, 'itens');
        } else {
            console.warn('[App] ⚠️ Formato de resposta inesperado:', data);
            produtosPagina = [];
            metadados = {
                totalCount: 0,
                pageCount: 1,
                currentPage: 1,
                perPage: 20
            };
        }
        
        // Salva no cache apenas se não for busca (busca não deve ser cacheada)
        if (!termoBusca) {
            cacheProdutos.set(pagina, {
                produtos: produtosPagina,
                metadados: metadados
            });
        }
        
        // Atualiza variáveis globais
        produtos = produtosPagina; // Apenas produtos da página atual
        produtosFiltrados = produtos; // Quando vem da API com busca, já está filtrado
        paginaAtual = pagina;
        metadadosPaginacao = metadados;
        window.paginacaoMetadados = metadados;
        
        console.log(`[App] ✅ Página ${pagina} carregada: ${produtosPagina.length} produto(s) de ${metadados.totalCount} total${termoBusca ? ` (busca: "${termoBusca}")` : ''}`);
        
        // Renderiza os produtos (já filtrados pela API se houver busca)
        renderizarProdutos(produtosFiltrados);
        atualizarControlesPaginacao();
        ocultarCarregando();
        
    } catch (error) {
        console.error('[App] ❌ Erro ao carregar produtos:', error);
        const container = document.getElementById('catalogo-produtos');
        if (container) {
            container.innerHTML = '<div class="col-span-full text-center py-16"><p class="text-red-600">Erro ao carregar produtos. Verifique sua conexão.</p></div>';
        }
        ocultarCarregando();
    }
}

/**
 * Mostra indicador de carregamento
 */
function mostrarCarregando() {
    const carregando = document.getElementById('carregando-produtos');
    if (carregando) {
        carregando.classList.remove('hidden');
    }
}

/**
 * Oculta indicador de carregamento
 */
function ocultarCarregando() {
    const carregando = document.getElementById('carregando-produtos');
    if (carregando) {
        carregando.classList.add('hidden');
    }
}

/**
 * Atualiza controles de paginação na interface (topo e rodapé)
 */
function atualizarControlesPaginacao() {
    const containerPaginacao = document.getElementById('controles-paginacao');
    const containerPaginacaoRodape = document.getElementById('controles-paginacao-rodape');
    
    if (!containerPaginacao && !containerPaginacaoRodape) {
        return; // Controles de paginação não existem ainda
    }
    
    const metadados = metadadosPaginacao || window.paginacaoMetadados;
    
    if (!metadados) {
        if (containerPaginacao) containerPaginacao.classList.add('hidden');
        if (containerPaginacaoRodape) containerPaginacaoRodape.classList.add('hidden');
        return;
    }
    
    // Mostra controles se houver mais de 1 página OU se totalCount > perPage
    const deveMostrar = metadados.pageCount > 1 || (metadados.totalCount > metadados.perPage);
    
    if (!deveMostrar) {
        if (containerPaginacao) containerPaginacao.classList.add('hidden');
        if (containerPaginacaoRodape) containerPaginacaoRodape.classList.add('hidden');
        return;
    }
    
    // Calcula informações de exibição
    const inicio = (metadados.currentPage - 1) * metadados.perPage + 1;
    const fim = Math.min(metadados.currentPage * metadados.perPage, metadados.totalCount);
    const textoInfo = `Mostrando ${inicio}-${fim} de ${metadados.totalCount} produtos`;
    const textoPagina = `Página ${metadados.currentPage} de ${metadados.pageCount}`;
    const podeAnterior = metadados.currentPage > 1;
    const podeProxima = metadados.currentPage < metadados.pageCount;
    
    // Atualiza controles do topo
    if (containerPaginacao) {
        containerPaginacao.classList.remove('hidden');
        
        const infoPaginacao = document.getElementById('info-paginacao');
        if (infoPaginacao) {
            infoPaginacao.textContent = textoInfo;
        }
        
        const paginaAtualInfo = document.getElementById('pagina-atual-info');
        if (paginaAtualInfo) {
            paginaAtualInfo.textContent = textoPagina;
        }
        
        const btnAnterior = document.getElementById('btn-pagina-anterior');
        const btnProxima = document.getElementById('btn-pagina-proxima');
        
        if (btnAnterior) {
            btnAnterior.disabled = !podeAnterior;
        }
        
        if (btnProxima) {
            btnProxima.disabled = !podeProxima;
        }
    }
    
    // Atualiza controles do rodapé
    if (containerPaginacaoRodape) {
        containerPaginacaoRodape.classList.remove('hidden');
        
        const infoPaginacaoRodape = document.getElementById('info-paginacao-rodape');
        if (infoPaginacaoRodape) {
            infoPaginacaoRodape.textContent = textoInfo;
        }
        
        const paginaAtualInfoRodape = document.getElementById('pagina-atual-info-rodape');
        if (paginaAtualInfoRodape) {
            paginaAtualInfoRodape.textContent = textoPagina;
        }
        
        const btnAnteriorRodape = document.getElementById('btn-pagina-anterior-rodape');
        const btnProximaRodape = document.getElementById('btn-pagina-proxima-rodape');
        
        if (btnAnteriorRodape) {
            btnAnteriorRodape.disabled = !podeAnterior;
        }
        
        if (btnProximaRodape) {
            btnProximaRodape.disabled = !podeProxima;
        }
    }
}

/**
 * Navega para próxima/anterior página
 */
window.navegarPagina = function(direcao) {
    const metadados = metadadosPaginacao || window.paginacaoMetadados;
    if (!metadados) {
        console.warn('[App] Metadados de paginação não disponíveis');
        return;
    }
    
    const novaPagina = paginaAtual + direcao;
    if (novaPagina < 1 || novaPagina > metadados.pageCount) {
        console.warn('[App] Página inválida:', novaPagina);
        return;
    }
    
    console.log('[App] Navegando para página:', novaPagina);
    carregarProdutos(novaPagina);
    
    // Scroll para o topo do catálogo
    const container = document.getElementById('catalogo-produtos');
    if (container) {
        container.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
};

/**
 * Filtra produtos - se houver termo de busca, recarrega da API
 * Caso contrário, mostra todos os produtos da página atual
 */
async function filtrarProdutos() {
    const termoBusca = document.getElementById('busca-produto')?.value?.trim() || '';
    const btnLimpar = document.getElementById('btn-limpar-busca');
    
    // Mostra/oculta botão de limpar busca
    if (btnLimpar) {
        btnLimpar.classList.toggle('hidden', !termoBusca);
    }
    
    if (!termoBusca) {
        // Sem busca: usa produtos já carregados
        produtosFiltrados = produtos;
        renderizarProdutos(produtosFiltrados);
    } else {
        // Com busca: recarrega da API (vai buscar em todas as páginas, não apenas na atual)
        console.log('[App] 🔍 Buscando produtos na API com termo:', termoBusca);
        await carregarProdutos(1, true, termoBusca); // Sempre começa na página 1 quando busca
        
        // --- OTIMIZAÇÃO PARA SCANNER ---
        // Se após a busca tivermos exatamente 1 produto AND
        // (o termo de busca for exatamente o código de barras ou referência)
        // Então abre o modal de quantidade automaticamente
        if (produtosFiltrados.length === 1) {
            const p = produtosFiltrados[0];
            const t = termoBusca.toLowerCase();
            if (
                (p.codigo_barras && p.codigo_barras.toLowerCase() === t) ||
                (p.codigo_referencia && p.codigo_referencia.toLowerCase() === t)
            ) {
                console.log('[Scanner] Correspondência exata encontrada! Abrindo modal de quantidade...');
                abrirModalQuantidade(p.id);
            }
        }
    }
}

function inicializarBuscaProdutos() {
    const inputBusca = document.getElementById('busca-produto');
    if (!inputBusca) return;
    
    // Filtra enquanto o usuário digita (debounce)
    let timeoutId;
    inputBusca.addEventListener('input', (e) => {
        clearTimeout(timeoutId);
        timeoutId = setTimeout(async () => {
            await filtrarProdutos();
        }, 300); // Aguarda 300ms após parar de digitar
    });
    
    // Filtra ao pressionar Enter
    inputBusca.addEventListener('keypress', async (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            await filtrarProdutos();
        }
    });
}

window.limparBusca = async function() {
    const inputBusca = document.getElementById('busca-produto');
    if (inputBusca) {
        inputBusca.value = '';
        // Recarrega produtos sem busca (volta para página 1)
        await carregarProdutos(1, true, '');
        inputBusca.focus();
    }
};

/**
 * Função global para trocar a foto do slideshow
 * @param {HTMLElement} btn - O botão clicado (seta)
 * @param {number} direcao - 1 para próxima, -1 para anterior
 * @param {Event} event - Evento de clique
 */
window.trocarFoto = function(btn, direcao, event) {
    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }

    const container = btn.closest('.slideshow-container');
    if (!container) return;

    const img = container.querySelector('.slideshow-img');
    const dots = container.querySelectorAll('.slideshow-dot');
    const fotos = JSON.parse(container.getAttribute('data-fotos') || '[]');
    let currentIndex = parseInt(container.getAttribute('data-current-index') || '0');

    if (fotos.length <= 1) return;

    // Calcula novo índice
    currentIndex += direcao;
    if (currentIndex >= fotos.length) currentIndex = 0;
    if (currentIndex < 0) currentIndex = fotos.length - 1;

    // Atualiza container
    container.setAttribute('data-current-index', currentIndex);

    // Atualiza imagem
    const novaFoto = fotos[currentIndex];
    const arquivoPath = novaFoto.arquivo_path.replace(/^\//, '');
    const baseUrl = CONFIG.URL_BASE_WEB.replace(/\/$/, '');
    img.src = `${baseUrl}/${arquivoPath}`;

    // Atualiza dots
    dots.forEach((dot, idx) => {
        if (idx === currentIndex) {
            dot.classList.add('bg-white', 'scale-125');
            dot.classList.remove('bg-white/50');
        } else {
            dot.classList.remove('bg-white', 'scale-125');
            dot.classList.add('bg-white/50');
        }
    });
};

/**
 * Retorna array de fotos e URL principal resolvida para o produto (reutilizado em Cards e Lista).
 */
function obterFotosEUrlProduto(produto) {
    let fotos = produto.fotos || [];

    if (fotos.length === 0 && produto.variacoes && produto.variacoes.length > 0) {
        fotos = produto.variacoes.reduce((acc, v) => {
            if (v.fotos && v.fotos.length > 0) {
                v.fotos.forEach(f => {
                    if (!acc.some(existente => existente.arquivo_path === f.arquivo_path)) {
                        acc.push(f);
                    }
                });
            }
            return acc;
        }, []);
    }

    let urlImagemPadrao = 'https://dummyimage.com/300x200/cccccc/ffffff.png&text=Sem+Imagem';
    if (fotos.length > 0 && fotos[0].arquivo_path) {
        const arquivoPath = fotos[0].arquivo_path.replace(/^\//, '');
        const baseUrl = CONFIG.URL_BASE_WEB.replace(/\/$/, '');
        urlImagemPadrao = `${baseUrl}/${arquivoPath}`;
    }

    return { fotos, urlImagemPadrao };
}

/**
 * Renderiza o espaço da foto com suporte a slideshow se houver múltiplas fotos
 */
function renderizarEspacoFoto(produto) {
    const { fotos, urlImagemPadrao } = obterFotosEUrlProduto(produto);

    if (fotos.length <= 1) {
        const urlParaModal = urlImagemPadrao.replace(/'/g, "\\'");
        const fotosJson = JSON.stringify(fotos).replace(/'/g, "&apos;");
        return `
            <div class="w-full h-48 bg-gray-50 flex items-center justify-center overflow-hidden p-2 cursor-zoom-in"
                 onclick="abrirGaleria(0, '${fotosJson}')">
                <img src="${urlImagemPadrao}" 
                     alt="${produto.nome}"
                     class="w-full h-full object-contain"
                     onerror="this.src='https://dummyimage.com/300x200/cccccc/ffffff.png&text=Erro'">
            </div>
        `;
    }

    // Gerar dots
    const dotsHtml = fotos.map((_, idx) => `
        <div class="slideshow-dot w-1.5 h-1.5 rounded-full transition-all duration-300 ${idx === 0 ? 'bg-white scale-125' : 'bg-white/50 shadow-sm'}"></div>
    `).join('');

    return `
        <div class="slideshow-container relative w-full h-48 bg-gray-50 group overflow-hidden cursor-zoom-in" 
             data-fotos='${JSON.stringify(fotos)}' 
             data-current-index="0"
             onclick="abrirGaleria(parseInt(this.getAttribute('data-current-index')), this.getAttribute('data-fotos'))">
            
            <!-- Imagem Principal -->
            <img src="${urlImagemPadrao}" 
                 alt="${produto.nome}"
                 class="slideshow-img w-full h-full object-contain p-2 transition-opacity duration-300"
                 onerror="this.src='https://dummyimage.com/300x200/cccccc/ffffff.png&text=Erro'">

            <!-- Setas de Navegação -->
            <button onclick="trocarFoto(this, -1, event)" 
                    class="absolute left-1 top-1/2 -translate-y-1/2 bg-black/30 hover:bg-black/50 text-white p-1 rounded-full opacity-80 group-hover:opacity-100 transition-opacity z-20">
                <svg xmlns="http://www.w3.org/2000/svg" class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M15 19l-7-7 7-7" />
                </svg>
            </button>
            <button onclick="trocarFoto(this, 1, event)" 
                    class="absolute right-1 top-1/2 -translate-y-1/2 bg-black/30 hover:bg-black/50 text-white p-1 rounded-full opacity-80 group-hover:opacity-100 transition-opacity z-20">
                <svg xmlns="http://www.w3.org/2000/svg" class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M9 5l7 7-7 7" />
                </svg>
            </button>

            <!-- Indicadores (Dots) -->
            <div class="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-1.5 z-20">
                ${dotsHtml}
            </div>
        </div>
    `;
}

/**
 * Renderiza uma tabela compacta com a prévia da grade (variações) do produto
 */
function renderizarPreviaGrade(produto) {
    if (!produto.variacoes || produto.variacoes.length === 0) return '';

    // Limita a 5 variações para não quebrar o layout
    const variacoesExibir = produto.variacoes.slice(0, 5);
    const temMais = produto.variacoes.length > 5;

    let html = `
    <div class="mt-3 mb-4 border-t border-gray-100 pt-2 px-1">
        <table class="w-full text-[10px] text-gray-600 font-mono">
            <thead>
                <tr class="text-gray-400 uppercase border-b border-gray-50 pb-1">
                    <th class="text-left font-bold pb-1">COR</th>
                    <th class="text-center font-bold pb-1">TAM</th>
                    <th class="text-center font-bold pb-1">EST</th>
                    <th class="text-right font-bold pb-1">VALOR</th>
                </tr>
            </thead>
            <tbody>
    `;

    variacoesExibir.forEach(v => {
        const preco = v.preco_promocional > 0 ? v.preco_promocional : v.preco_venda_sugerido;
        html += `
            <tr class="border-b border-gray-50 last:border-0 hover:bg-gray-50">
                <td class="py-1 truncate max-w-[60px]" title="${v.cor || '-'}">${v.cor || '-'}</td>
                <td class="py-1 text-center font-bold">${v.tamanho || '-'}</td>
                <td class="py-1 text-center ${v.estoque_atual > 0 ? 'text-green-600' : 'text-red-500'}">${v.estoque_atual || 0}</td>
                <td class="py-1 text-right font-bold text-blue-600">${formatarMoeda(preco)}</td>
            </tr>
        `;
    });

    html += `
            </tbody>
        </table>
        ${temMais ? `
            <div class="text-[9px] text-center text-orange-500 font-bold mt-1 uppercase italic">
                + ${produto.variacoes.length - 5} variações disponíveis
            </div>
        ` : ''}
    </div>
    `;

    return html;
}

function atualizarBotoesModoVisualizacao() {
    const btnCards = document.getElementById('btn-view-cards');
    const btnLista = document.getElementById('btn-view-lista');
    if (!btnCards || !btnLista) return;

    const ativo = 'bg-brand-600 text-white';
    const inativo = 'text-gray-600 hover:text-gray-800 bg-transparent';

    btnCards.className = `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${modoVisualizacao === 'cards' ? ativo : inativo}`;
    btnLista.className = `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${modoVisualizacao === 'lista' ? ativo : inativo}`;
}

window.alternarModoVisualizacao = function(modo) {
    modoVisualizacao = modo === 'lista' ? 'lista' : 'cards';
    localStorage.setItem('venda_direta_view_mode', modoVisualizacao);
    atualizarBotoesModoVisualizacao();
    renderizarProdutos(produtosFiltrados);
    if (typeof atualizarBadgesProdutosNoCarrinho === 'function') {
        atualizarBadgesProdutosNoCarrinho();
    }
};

function renderizarTabelaProdutos(listaProdutos) {
    const linhas = listaProdutos.map(produto => {
        const { fotos, urlImagemPadrao } = obterFotosEUrlProduto(produto);
        const fotosJson = JSON.stringify(fotos).replace(/'/g, "&apos;");
        const precoExibido = produto.preco_final || produto.preco_venda_sugerido;
        const emPromocao = produto.em_promocao || false;
        const precoOriginal = emPromocao ? produto.preco_venda_sugerido : null;
        const estoqueNum = parseFloat(produto.estoque_atual || 0);
        const unidade = produto.unidade_medida || 'UN';
        const categoria = produto.categoria_nome || (produto.categoria && produto.categoria.nome) || '-';

        const acaoBtn = produto.possui_grade
            ? `<button onclick="abrirModalVariacoes('${produto.id}')" class="bg-orange-500 hover:bg-orange-600 text-white font-bold py-1.5 px-3 rounded-lg text-xs transition-colors whitespace-nowrap">🏷️ Opções</button>`
            : (estoqueNum <= 0
                ? `<button disabled class="bg-gray-200 text-gray-400 font-semibold py-1.5 px-3 rounded-lg text-xs cursor-not-allowed whitespace-nowrap" title="Produto sem estoque">🚫 Sem estoque</button>`
                : `<button onclick="abrirModalQuantidade('${produto.id}')" class="bg-brand-600 hover:bg-brand-700 text-white font-semibold py-1.5 px-3 rounded-lg text-xs transition-colors whitespace-nowrap">🛒 Adicionar</button>`);

        return `
        <tr class="border-b border-gray-100 hover:bg-gray-50 transition-colors" data-produto-card="${produto.id}">
            <td class="p-3 w-16">
                <div class="w-12 h-12 rounded-lg bg-gray-100 border border-gray-200 overflow-hidden flex items-center justify-center cursor-zoom-in shrink-0"
                     onclick="abrirGaleria(0, '${fotosJson}')">
                    <img src="${urlImagemPadrao}"
                         alt="${produto.nome}"
                         class="w-full h-full object-cover"
                         onerror="this.src='https://dummyimage.com/100x100/cccccc/ffffff.png&text=Sem+Foto'">
                </div>
            </td>
            <td class="p-3 min-w-[240px]">
                <div class="flex flex-wrap items-center gap-1.5 mb-0.5">
                    <span class="font-bold text-sm text-gray-800">${produto.nome}</span>
                    <span class="badge-no-carrinho hidden bg-green-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">✓ No Carrinho</span>
                    ${emPromocao ? '<span class="bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded">PROMOÇÃO</span>' : ''}
                    ${produto.com_nota ? '<span class="px-1 rounded text-[10px] font-bold bg-blue-100 text-blue-700 border border-blue-200" title="Última compra com Nota Fiscal">NF</span>' : ''}
                    ${produto.possui_grade ? '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-orange-100 text-orange-700">GRADE</span>' : ''}
                    ${produto.venda_fracionada ? '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-100 text-purple-700">FRAC.</span>' : ''}
                </div>
            </td>
            <td class="p-3 text-xs font-mono text-gray-600 whitespace-nowrap">${produto.codigo_barras || '-'}</td>
            <td class="p-3 text-xs font-mono text-gray-600 whitespace-nowrap">${produto.codigo_referencia || '-'}</td>
            <td class="p-3 text-xs font-semibold text-gray-700 uppercase whitespace-nowrap">${produto.marca || '-'}</td>
            <td class="p-3 text-xs text-gray-600 whitespace-nowrap">${categoria}</td>
            <td class="p-3 text-xs font-bold text-gray-700 text-center whitespace-nowrap">${unidade}</td>
            <td class="p-3 whitespace-nowrap text-right">
                ${emPromocao && precoOriginal ? `
                    <div class="text-[10px] text-gray-400 line-through">${formatarMoeda(precoOriginal)}</div>
                    <div class="text-sm font-bold text-red-600">${formatarMoeda(precoExibido)}</div>
                ` : `
                    <div class="text-sm font-bold text-brand-600">${formatarMoeda(precoExibido)}</div>
                `}
            </td>
            <td class="p-3 text-xs font-semibold whitespace-nowrap text-center ${estoqueNum > 0 ? 'text-green-600' : 'text-red-600'}">
                ${estoqueNum > 0 ? formatarQuantidade(produto.estoque_atual, produto.venda_fracionada) : '0'}
            </td>
            <td class="p-3 text-right whitespace-nowrap">${acaoBtn}</td>
        </tr>`;
    }).join('');

    return `
    <div class="bg-white rounded-lg shadow-lg border border-gray-200 overflow-hidden">
        <div class="overflow-x-auto">
            <table class="min-w-[1050px] w-full text-left border-collapse">
                <thead class="bg-gray-100 text-gray-700 text-[11px] font-bold uppercase tracking-wider border-b border-gray-200">
                    <tr>
                        <th class="p-3">Foto</th>
                        <th class="p-3">Produto</th>
                        <th class="p-3">Cód. Barras</th>
                        <th class="p-3">Referência</th>
                        <th class="p-3">Marca</th>
                        <th class="p-3">Grupo</th>
                        <th class="p-3 text-center">Und.</th>
                        <th class="p-3 text-right">Preço</th>
                        <th class="p-3 text-center">Estoque</th>
                        <th class="p-3 text-right">Ação</th>
                    </tr>
                </thead>
                <tbody>${linhas}</tbody>
            </table>
        </div>
    </div>`;
}

function renderizarProdutos(listaProdutos) {
    const container = document.getElementById('catalogo-produtos');
    if (!container) {
        console.error('[App] ❌ Container de produtos não encontrado');
        return;
    }

    atualizarBotoesModoVisualizacao();
    if (modoVisualizacao === 'lista') {
        container.className = 'block w-full';
    } else {
        container.className = 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4';
    }
    
    console.log('[App] 🎨 Renderizando produtos:', {
        total: listaProdutos.length,
        produtos: listaProdutos.slice(0, 3).map(p => ({ id: p.id, nome: p.nome })) // Primeiros 3 para debug
    });
    
    if (listaProdutos.length === 0) {
        const termoBusca = document.getElementById('busca-produto')?.value?.trim() || '';
        if (termoBusca) {
            container.innerHTML = `<div class="col-span-full text-center py-16">
                <svg class="h-16 w-16 mx-auto mb-4 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path>
                </svg>
                <p class="text-gray-600 font-medium">Nenhum produto encontrado</p>
                <p class="text-sm text-gray-500 mt-2">Tente buscar com outro termo</p>
            </div>`;
        } else {
            container.innerHTML = `<div class="col-span-full text-center py-16"><p class="text-gray-500">Nenhum produto disponível no momento.</p></div>`;
        }
        console.warn('[App] ⚠️ Nenhum produto para renderizar');
        return;
    }
    
    if (modoVisualizacao === 'lista') {
        container.innerHTML = renderizarTabelaProdutos(listaProdutos);
        return;
    }

    container.innerHTML = listaProdutos.map(produto => {
        // ✅ CORREÇÃO: Usar preço promocional se disponível
        const precoExibido = produto.preco_final || produto.preco_venda_sugerido;
        const emPromocao = produto.em_promocao || false;
        const precoOriginal = emPromocao ? produto.preco_venda_sugerido : null;
        
        return `
        <div class="bg-white rounded-lg shadow-lg overflow-hidden hover:shadow-xl flex flex-col relative" data-produto-card="${produto.id}">
            <div class="badge-no-carrinho hidden absolute top-2 right-2 bg-green-500 text-white text-[10px] font-bold px-2 py-1 rounded-full z-10 shadow-sm">✓ No Carrinho</div>
            ${emPromocao ? '<div class="absolute top-2 left-2 bg-red-500 text-white text-[10px] font-bold px-2 py-1 rounded z-10 shadow-sm">PROMOÇÃO</div>' : ''}
            
            ${renderizarEspacoFoto(produto)}

            <div class="p-4 flex flex-col flex-grow">
                <div class="text-[9px] text-gray-400 font-mono mb-0.5 truncate flex items-center gap-1" title="Código de Barras / Ref">
                    <span class="flex-grow truncate">
                        ${produto.codigo_barras ? `EAN: ${produto.codigo_barras}` : ''} 
                        ${produto.codigo_referencia ? `Ref: ${produto.codigo_referencia}` : ''}
                    </span>
                    ${produto.com_nota ? `
                        <span class="inline-flex items-center px-1 rounded-[2px] text-[9px] font-bold bg-blue-100 text-blue-700 border border-blue-200 shrink-0" title="Última compra com Nota Fiscal">
                            NF
                        </span>
                    ` : ''}
                </div>
                
                ${produto.marca ? `
                    <div class="text-[10px] font-semibold text-brand-600 uppercase tracking-wider mb-1 truncate" title="Marca: ${produto.marca}">
                        ${produto.marca}
                    </div>
                ` : `
                    <div class="text-[10px] text-transparent select-none mb-1">
                        &nbsp;
                    </div>
                `}
                
                <h3 class="text-sm font-bold text-gray-800 mb-2 leading-tight line-clamp-2" title="${produto.nome}">
                    ${produto.nome}
                </h3>
                
                ${renderizarPreviaGrade(produto)}

                <div class="flex items-center justify-between mb-4 mt-auto">
                    <div class="flex flex-col">
                        ${emPromocao && precoOriginal ? `
                            <span class="text-[10px] text-gray-500 line-through">${formatarMoeda(precoOriginal)}</span>
                            <span class="text-xl font-bold text-red-600">${formatarMoeda(precoExibido)}</span>
                        ` : `
                            <span class="text-xl font-bold text-brand-600">${formatarMoeda(precoExibido)}</span>
                        `}
                    </div>
                    <span class="text-[10px] ${produto.estoque_atual > 0 ? 'text-green-600' : 'text-red-600'} font-semibold">
                        ${produto.estoque_atual > 0 ? `${formatarQuantidade(produto.estoque_atual, produto.venda_fracionada)} em estoque` : 'Sem estoque'}
                    </span>
                </div>
                ${produto.possui_grade ? `
                    <button onclick="abrirModalVariacoes('${produto.id}')" class="w-full bg-orange-500 hover:bg-orange-600 text-white font-bold py-2.5 px-4 rounded-lg text-sm transition-all shadow-sm flex items-center justify-center gap-2">
                        <span>🏷️ Escolher Opções</span>
                    </button>
                ` : (parseFloat(produto.estoque_atual || 0) <= 0 ? `
                    <button disabled class="w-full bg-gray-200 text-gray-400 font-semibold py-2 px-4 rounded-lg text-sm cursor-not-allowed flex items-center justify-center gap-1" title="Produto sem estoque">
                        <span>🚫 Sem estoque</span>
                    </button>
                ` : `
                    <button onclick="abrirModalQuantidade('${produto.id}')" class="w-full bg-brand-600 hover:bg-brand-700 text-white font-semibold py-2 px-4 rounded-lg text-sm transition-colors">
                        🛒 Adicionar
                    </button>
                `)}
            </div>
        </div>`;
    }).join('');
}

// --- LÓGICA DO MODAL DE QUANTIDADE ---
window.produtoAtualModal = null;

window.atualizarPrecoModal = function() {
    const inputQtd = document.getElementById('input-quantidade');
    const subtotalElement = document.getElementById('subtotal-modal');
    if (!inputQtd || !subtotalElement || !window.produtoAtualModal) return;

    let qtd = parseFloat(inputQtd.value.replace(',', '.')) || 0;
    
    // ✅ CORREÇÃO: Busca o preço dinâmico baseado na escala (0.5m3 -> 200, 1.0m3 -> 180)
    const precoVigente = getPrecoVigente(window.produtoAtualModal, qtd);
    
    // O subtotal agora reflete exatamente a escala atingida
    const subtotal = qtd * precoVigente;
    subtotalElement.textContent = formatarMoeda(subtotal);
};

window.incrementarModal = function() {
    const inputQtd = document.getElementById('input-quantidade');
    if (!inputQtd || !window.produtoAtualModal) return;
    
    const passo = window.produtoAtualModal.venda_fracionada ? 0.1 : 1;
    let qtd = parseFloat(inputQtd.value.replace(',', '.')) || 0;
    
    qtd = Math.round((qtd + passo) * 1000) / 1000;
    inputQtd.value = formatarQuantidade(qtd, window.produtoAtualModal.venda_fracionada);
    window.atualizarPrecoModal();
};

window.decrementarModal = function() {
    const inputQtd = document.getElementById('input-quantidade');
    if (!inputQtd || !window.produtoAtualModal) return;
    
    const passo = window.produtoAtualModal.venda_fracionada ? 0.1 : 1;
    let qtd = parseFloat(inputQtd.value.replace(',', '.')) || 0;
    
    if (qtd > passo) {
        qtd = Math.round((qtd - passo) * 1000) / 1000;
        inputQtd.value = formatarQuantidade(qtd, window.produtoAtualModal.venda_fracionada);
        window.atualizarPrecoModal();
    }
};

window.abrirModalQuantidade = function(produtoId) {
    const produto = produtos.find(p => p.id === produtoId);
    if (!produto) return;
    
    window.produtoAtualModal = produto;

    const inputQtd = document.getElementById('input-quantidade');
    document.getElementById('nome-produto-modal').textContent = produto.nome;
    const precoExibido = produto.preco_final || produto.preco_venda_sugerido;
    document.getElementById('preco-produto-modal').textContent = formatarMoeda(precoExibido);
    
    // Configura input para fracionados
    const permiteFracionado = !!produto.venda_fracionada;
    const estoque = permiteFracionado ? parseFloat(produto.estoque_atual || 0) : parseInt(produto.estoque_atual || 0);
    const unidadeMedida = produto.unidade_medida || 'un';
    
    // 🆕 Exibe estoque disponível no modal
    const estoqueEl = document.getElementById('estoque-modal');
    if (estoqueEl) {
        if (estoque > 0) {
            estoqueEl.textContent = `📦 Estoque disponível: ${formatarQuantidade(estoque, permiteFracionado)} ${unidadeMedida}`;
            estoqueEl.className = 'text-xs font-semibold text-green-600 bg-green-50 px-3 py-1 rounded-full inline-block';
        } else {
            estoqueEl.textContent = '🚫 Sem estoque disponível';
            estoqueEl.className = 'text-xs font-semibold text-red-600 bg-red-50 px-3 py-1 rounded-full inline-block';
        }
    }
    
    // ✅ NOVO: Inicia com a primeira faixa da escala se existir
    let qtdInicial = 1;
    const qtdEscala1 = parseFloat(produto.qtd_escala_1 || 0);
    if (qtdEscala1 > 0) {
        qtdInicial = qtdEscala1;
    }
    
    inputQtd.value = formatarQuantidade(qtdInicial, permiteFracionado);
    
    // Atualiza o subtotal inicial
    window.atualizarPrecoModal();
    
    document.getElementById('btn-confirmar-adicionar').onclick = () => {
        const valorRaw = inputQtd.value.replace(',', '.');
        const quantidade = parseFloat(valorRaw);
        
        if (quantidade > 0) {
            // 🆕 Validação de estoque: impede adicionar quantidade maior que o disponível
            if (estoque > 0 && quantidade > estoque) {
                alert(`❌ Estoque insuficiente!\n\nDisponível: ${formatarQuantidade(estoque, permiteFracionado)} ${unidadeMedida}\nSolicitado: ${formatarQuantidade(quantidade, permiteFracionado)} ${unidadeMedida}\n\nPor favor, ajuste a quantidade.`);
                return;
            }
            
            const arquivoPath = produto.fotos?.[0]?.arquivo_path?.replace(/^\//, '') || '';
            const baseUrl = CONFIG.URL_BASE_WEB.replace(/\/$/, '');
            const produtoComImagem = { ...produto, imagem: arquivoPath ? `${baseUrl}/${arquivoPath}` : null };
            if (adicionarAoCarrinho(produtoComImagem, quantidade)) {
                atualizarBadgeProduto(produtoId, true);
                atualizarBadgeCarrinho();
                fecharModal('modal-quantidade');
            }
        } else {
            alert(`Quantidade inválida.`);
        }
    };
    abrirModal('modal-quantidade');
    
    // Foco automático no input de quantidade após o modal abrir (com pequeno delay para animação)
    setTimeout(() => {
        inputQtd.focus();
        inputQtd.select();
    }, 350);
};

/**
 * Limpa todos os itens do carrinho com confirmação
 */
window.limparTodoOCarrinho = async function() {
    if (confirm('Tem certeza que deseja remover todos os itens do carrinho desta loja? Esta ação não pode ser desfeita.')) {
        try {
            await limparCarrinho(CONFIG.ID_USUARIO_LOJA);
            renderizarCarrinho();
            atualizarBadgeCarrinho();
            
            // Garantir que os badges nos cards de produtos sumam
            document.querySelectorAll('.badge-no-carrinho').forEach(badge => {
                badge.classList.add('hidden');
            });

            console.log('[Carrinho] Limpeza total realizada com sucesso.');
        } catch (error) {
            console.error('[Carrinho] Erro ao limpar:', error);
            alert('Erro ao limpar o carrinho. Tente novamente.');
        }
    }
};

window.abrirCarrinho = function() { renderizarCarrinho(); abrirModal('modal-carrinho'); };

// --- LÓGICA DE ITEM AVULSO ---
function aplicarConfiguracaoVendaAvulsa(ativo) {
    const btnAvulso = document.getElementById('btn-item-avulso');
    const btnCamera = document.getElementById('btn-scan-camera');

    if (ativo) {
        if (btnAvulso) btnAvulso.classList.remove('hidden');
        if (btnCamera) {
            btnCamera.classList.remove('right-2');
            btnCamera.classList.add('right-10');
        }
    } else {
        if (btnAvulso) btnAvulso.classList.add('hidden');
        if (btnCamera) {
            btnCamera.classList.remove('right-10');
            btnCamera.classList.add('right-2');
        }
    }
}
window.aplicarConfiguracaoVendaAvulsa = aplicarConfiguracaoVendaAvulsa;

window.abrirModalItemAvulso = function() {
    if (!CONFIG.VENDA_AVULSA_ATIVA) {
        window.mostrarToast?.("Venda avulsa desabilitada nas configurações da loja.", "warning");
        return;
    }
    document.getElementById('avulso-nome').value = '';
    document.getElementById('avulso-preco').value = '';
    document.getElementById('avulso-qtd').value = '1';
    abrirModal('modal-item-avulso');
};

window.confirmarItemAvulso = function() {
    if (!CONFIG.VENDA_AVULSA_ATIVA) {
        fecharModal('modal-item-avulso');
        window.mostrarToast?.("Venda avulsa desabilitada nas configurações da loja.", "warning");
        return;
    }
    const nome = document.getElementById('avulso-nome').value.trim();
    const precoRaw = document.getElementById('avulso-preco').value.replace(/\./g, '').replace(',', '.');
    const qtd = parseFloat(document.getElementById('avulso-qtd').value) || 0;
    const preco = parseFloat(precoRaw) || 0;

    if (!nome || preco <= 0 || qtd <= 0) {
        alert("Por favor, preencha nome, preço e quantidade corretamente.");
        return;
    }

    // Produto Âncora
    const produtoAvulso = {
        id: '00000000-0000-0000-0000-000000000000',
        nome: nome,
        preco_venda_sugerido: preco,
        preco_final: preco,
        quantidade: qtd,
        nome_item_manual: nome, // Campo para o backend
        is_avulso: true
    };

    if (adicionarAoCarrinho(produtoAvulso, qtd)) {
        atualizarBadgeCarrinho();
        fecharModal('modal-item-avulso');
        renderizarCarrinho();
        window.mostrarToast?.("Item avulso adicionado!");
    }
};

function popularFormasPagamento(formas, usandoCache = false) {
    const select = document.getElementById('forma-pagamento');
    if (!select) return;
    
    // Remove listener anterior se existir (evita duplicação)
    const novoSelect = select.cloneNode(true);
    select.parentNode.replaceChild(novoSelect, select);
    const selectAtual = document.getElementById('forma-pagamento');
    
    selectAtual.innerHTML = '<option value="">Selecione o pagamento...</option>';
    
    // Remove avisos anteriores se existirem
    const avisoAnterior = document.querySelector('.aviso-offline-pagamento');
    if (avisoAnterior) {
        avisoAnterior.remove();
    }
    
    if (formas && formas.length > 0) {
        selectAtual.disabled = false;
        const temMpConfigurado = Boolean(window.GATEWAY_CONFIG?.tem_mercado_pago || (window.GATEWAY_CONFIG?.habilitado && window.GATEWAY_CONFIG?.gateway === 'mercadopago'));
        let pixJaAdicionadoMp = false;
        let cartaoCreditoJaAdicionadoMp = false;
        let cartaoDebitoJaAdicionadoMp = false;
        let walletJaAdicionadoMp = false;

        formas.forEach(forma => {
            const nomeLower = (forma.nome || '').toLowerCase();
            const tipo = forma.tipo || '';
            const isPix = tipo === 'PIX' || tipo === 'PIX_ESTATICO' || nomeLower.includes('pix');
            const isDebito = tipo === 'CARTAO_DEBITO' || nomeLower.includes('débito') || nomeLower.includes('debito');
            const isCartaoManual = tipo === 'CARTAO' || tipo === 'CARTAO_CREDITO' || isDebito || nomeLower.includes('cartão') || nomeLower.includes('cartao');
            
            if (isPix && temMpConfigurado) {
                // 1. PIX Dinâmico Mercado Pago (Baixa Automática) - Oculta PIX Estático quando a loja tem MP integrado
                if (!pixJaAdicionadoMp) {
                    const optMp = new Option('⚡ PIX Mercado Pago (Baixa Auto)', forma.id);
                    optMp.setAttribute('data-tipo', 'PIX_MERCADOPAGO');
                    selectAtual.options[selectAtual.options.length] = optMp;
                    pixJaAdicionadoMp = true;
                }
            } else if (isCartaoManual && temMpConfigurado) {
                // 2. Se a loja tem MP integrado, diferencia Crédito e Débito via Mercado Pago
                if (isDebito) {
                    if (!cartaoDebitoJaAdicionadoMp) {
                        const optDebito = new Option('💳 Cartão de Débito (Mercado Pago)', forma.id);
                        optDebito.setAttribute('data-tipo', 'CARTAO_DEBITO_MP');
                        selectAtual.options[selectAtual.options.length] = optDebito;
                        cartaoDebitoJaAdicionadoMp = true;
                    }
                } else {
                    if (!cartaoCreditoJaAdicionadoMp) {
                        const optCredito = new Option('💳 Cartão de Crédito (Mercado Pago)', forma.id);
                        optCredito.setAttribute('data-tipo', 'MERCADOPAGO');
                        selectAtual.options[selectAtual.options.length] = optCredito;
                        cartaoCreditoJaAdicionadoMp = true;
                    }
                }
            } else {
                let nomeExibicao = forma.nome;
                if (tipo === 'MERCADOPAGO') {
                    nomeExibicao = '💳 Cartão de Crédito (Mercado Pago)';
                    cartaoCreditoJaAdicionadoMp = true;
                } else if (tipo === 'MP_POINT') {
                    nomeExibicao = '📟 Mercado Pago Point (Maquininha)';
                }
                const option = new Option(nomeExibicao, forma.id);
                option.setAttribute('data-tipo', tipo);
                selectAtual.options[selectAtual.options.length] = option;
            }
        });

        // 3. Carteira Digital / Aproximação (Google Pay, Apple Pay & 1-Clique)
        if (temMpConfigurado && !walletJaAdicionadoMp) {
            const formaBase = formas.find(f => (f.tipo === 'MERCADOPAGO' || f.tipo === 'CARTAO_CREDITO' || f.tipo === 'CARTAO' || f.tipo === 'PIX')) || formas[0];
            if (formaBase) {
                const optWallet = new Option('📱 Carteira Digital / Aproximação (Google Pay / 1-Clique)', formaBase.id);
                optWallet.setAttribute('data-tipo', 'MP_WALLET');
                selectAtual.options[selectAtual.options.length] = optWallet;
                walletJaAdicionadoMp = true;
            }
        }
        formasPagamento = formas;
        // Disponibiliza globalmente para validação em order.js
        window.formasPagamento = formas;
        
        // Adiciona listener para controlar parcelas baseado na forma de pagamento
        selectAtual.addEventListener('change', controlarParcelasPorFormaPagamento);
        
        // Mostra aviso se estiver usando cache offline
        if (usandoCache && !navigator.onLine) {
            const avisoOffline = document.createElement('div');
            avisoOffline.className = 'bg-yellow-50 border border-yellow-200 rounded-lg p-2 mt-2 text-xs text-yellow-800 aviso-offline-pagamento';
            avisoOffline.innerHTML = 'ℹ️ <strong>Modo Offline:</strong> Usando formas de pagamento salvas. Algumas opções podem estar desatualizadas.';
            const parent = selectAtual.parentElement;
            if (parent) {
                parent.appendChild(avisoOffline);
            }
        }
    } else {
        selectAtual.options[0] = new Option('Nenhuma forma de pgto.', '');
        selectAtual.disabled = true;
        
        // Se estiver offline e não tiver formas, mostra mensagem
        if (!navigator.onLine) {
            const avisoOffline = document.createElement('div');
            avisoOffline.className = 'bg-red-50 border border-red-200 rounded-lg p-2 mt-2 text-xs text-red-800 aviso-offline-pagamento';
            avisoOffline.innerHTML = '⚠️ <strong>Modo Offline:</strong> Nenhuma forma de pagamento encontrada no cache. Conecte-se à internet para carregar as opções.';
            const parent = selectAtual.parentElement;
            if (parent) {
                parent.appendChild(avisoOffline);
            }
        }
    }
}

/**
 * Controla o campo de parcelas baseado na forma de pagamento selecionada
 * Se for DINHEIRO ou PIX, desabilita parcelamento e força "À vista"
 */
function controlarParcelasPorFormaPagamento() {
    const selectFormaPagamento = document.getElementById('forma-pagamento');
    const selectParcelas = document.getElementById('numero-parcelas');
    const campoDataPrimeiroPagamento = document.getElementById('campo-data-primeiro-pagamento');
    const campoIntervaloParcelas = document.getElementById('campo-intervalo-parcelas');
    
    if (!selectFormaPagamento || !selectParcelas) return;
    
    const formaPagamentoId = selectFormaPagamento.value;
    if (!formaPagamentoId) {
        // Se nenhuma forma foi selecionada, habilita parcelas normalmente
        selectParcelas.disabled = false;
        return;
    }
    
    // Busca a forma de pagamento selecionada
    const formaSelecionada = formasPagamento.find(f => f.id === formaPagamentoId);
    if (!formaSelecionada) return;
    
    const tipo = formaSelecionada.tipo || '';
    
    // Campo de cliente (apenas para vendas parceladas)
    const campoCliente = document.getElementById('campo-cliente-parcelado');
    
    // Se for DINHEIRO, PIX ou PIX ESTATICO, desabilita parcelamento
    if (tipo === 'DINHEIRO' || tipo === 'PIX' || tipo === 'PIX_ESTATICO') {
        // SEMPRE força para "À vista" - IMPORTANTE: fazer ANTES de desabilitar
        selectParcelas.value = '1';
        // Dispara evento change para atualizar campos relacionados
        selectParcelas.dispatchEvent(new Event('change', { bubbles: true }));
        selectParcelas.disabled = true;
        
        // Oculta campos de parcelamento e cliente
        if (campoDataPrimeiroPagamento) {
            campoDataPrimeiroPagamento.classList.add('hidden');
            campoDataPrimeiroPagamento.value = '';
        }
        if (campoIntervaloParcelas) {
            campoIntervaloParcelas.classList.add('hidden');
        }
        if (campoCliente) {
            campoCliente.classList.add('hidden');
            // Limpa dados do cliente
            clienteAtual = null;
            setClienteAtual(null);
            document.getElementById('cliente_id').value = '';
            document.getElementById('info-cliente').classList.add('hidden');
            document.getElementById('msg-cadastrar-cliente').classList.add('hidden');
        }
        
        console.log('[App] 🔒 Parcelamento desabilitado para forma de pagamento:', tipo);
    } else {
        // Habilita parcelamento para outras formas
        selectParcelas.disabled = false;
        
        // Mostra/oculta campos de parcelamento baseado no número de parcelas
        const numeroParcelas = parseInt(selectParcelas.value, 10) || 1;
        if (numeroParcelas > 1) {
            if (campoDataPrimeiroPagamento) {
                campoDataPrimeiroPagamento.classList.remove('hidden');
            }
            if (campoIntervaloParcelas) {
                campoIntervaloParcelas.classList.remove('hidden');
            }
            // Mostra campo de cliente para vendas parceladas
            if (campoCliente) {
                campoCliente.classList.remove('hidden');
            }
        } else {
            if (campoDataPrimeiroPagamento) {
                campoDataPrimeiroPagamento.classList.add('hidden');
            }
            if (campoIntervaloParcelas) {
                campoIntervaloParcelas.classList.add('hidden');
            }
            // Oculta campo de cliente para vendas à vista
            if (campoCliente) {
                campoCliente.classList.add('hidden');
                clienteAtual = null;
                setClienteAtual(null);
                document.getElementById('cliente_id').value = '';
                document.getElementById('info-cliente').classList.add('hidden');
                document.getElementById('msg-cadastrar-cliente').classList.add('hidden');
            }
        }
        
        console.log('[App] ✅ Parcelamento habilitado para forma de pagamento:', tipo);
    }
}

window.abrirModalPedido = async function() {
    fecharModal('modal-carrinho');
    document.getElementById('form-cliente-pedido').reset();
    colaboradorAtual = null;
    clienteAtual = null;
    setClienteAtual(null);
    document.getElementById('info-vendedor').classList.add('hidden');
    document.getElementById('info-cliente').classList.add('hidden');
    document.getElementById('msg-cadastrar-cliente').classList.add('hidden');
    document.getElementById('campo-cliente-parcelado').classList.add('hidden');
    // Limpa CPF do consumidor antes de pré-preencher
    const inputCpfConsumidor = document.getElementById('consumidor_cpf');
    if (inputCpfConsumidor) inputCpfConsumidor.value = '';
    // Reseta estado do campo de vendedor (caso venha de sessão anterior)
    const cpfVendedorInput = document.getElementById('vendedor_cpf_busca');
    const btnBuscarVendedor = document.querySelector('button[onclick="window.buscarVendedor()"]');
    if (cpfVendedorInput) { cpfVendedorInput.removeAttribute('readonly'); cpfVendedorInput.classList.remove('bg-gray-100', 'cursor-not-allowed'); }
    if (btnBuscarVendedor) btnBuscarVendedor.classList.remove('hidden');
    popularOpcoesParcelas();
    abrirModal('modal-cliente-pedido');
    
    // ✅ Sincroniza estado do desconto global a partir do DOM (fonte de verdade)
    // Necessário porque o estado em memória do cart.js pode não refletir o DOM após re-renders
    const _syncDgValor = document.getElementById('input-desconto-global-valor')?.value || '0';
    const _syncDgTipo = document.getElementById('input-desconto-global-tipo')?.value || 'valor';
    const _syncDgObs = document.getElementById('input-desconto-global-obs')?.value || '';
    const _syncAcValor = document.getElementById('input-acrescimo-valor')?.value || '0';
    const _syncAcTipo = document.getElementById('input-acrescimo-tipo')?.value || 'valor';
    const _syncAcObs = document.getElementById('input-acrescimo-obs')?.value || '';
    setDescontoGlobal(_syncDgValor, _syncDgTipo, _syncDgObs);
    setAcrescimo(_syncAcValor, _syncAcTipo, _syncAcObs);
    
    // ✅ Atualiza o bloco de resumo financeiro no modal de finalização
    atualizarResumoModalFinalizar();
    

    // Preencher automaticamente CPF do vendedor se o usuário logado for vendedor
    preencherDadosVendedor();
    // Preencher automaticamente CPF do consumidor com o CPF do colaborador logado foi desativado a pedido do usuário
    // preencherCpfConsumidor();
    
    try {
        const estaOffline = !navigator.onLine;
        const formas = await carregarFormasPagamento(CONFIG.ID_USUARIO_LOJA);
        
        // Remove avisos anteriores se existirem
        const avisoAnterior = document.querySelector('.aviso-offline-pagamento');
        if (avisoAnterior) {
            avisoAnterior.remove();
        }
        
        // Passa flag indicando se está usando cache
        popularFormasPagamento(formas, estaOffline);
        
        // Mostra aviso se estiver offline e usando cache
        if (estaOffline && formas.length > 0) {
            console.log('[App] ℹ️ Usando formas de pagamento do cache (modo offline)');
        }
        
        // Verifica se já há uma forma selecionada (após popular)
        // Usa setTimeout para garantir que o DOM foi atualizado
        setTimeout(() => {
            controlarParcelasPorFormaPagamento();
            // Força novamente após um pequeno delay para garantir
            setTimeout(() => controlarParcelasPorFormaPagamento(), 50);
        }, 100);
    } catch (error) {
        console.error('[App] ❌ Erro ao carregar formas de pagamento:', error);
        // Tenta carregar do cache mesmo em caso de erro
        try {
            const formasCache = await carregarFormasPagamentoCache();
            if (formasCache.length > 0) {
                console.log('[App] 📦 Usando formas de pagamento do cache após erro');
                popularFormasPagamento(formasCache, !navigator.onLine);
            } else {
                popularFormasPagamento([]);
            }
        } catch (cacheError) {
            console.error('[App] ❌ Erro ao carregar do cache:', cacheError);
            popularFormasPagamento([]);
        }
    }
};

/**
 * Preenche automaticamente os dados do vendedor se o usuário logado for colaborador/vendedor
 */
function preencherDadosVendedor() {
    const colaborador = getColaboradorData();
    if (colaborador && colaborador.cpf) {
        const cpfInput = document.getElementById('vendedor_cpf_busca');
        if (cpfInput) {
            // Formata o CPF com máscara (formato: 000.000.000-00)
            const cpfLimpo = colaborador.cpf.replace(/[^\d]/g, '');
            const cpfFormatado = cpfLimpo.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
            cpfInput.value = cpfFormatado;

            // ✅ Torna o campo somente leitura — colaborador já identificado
            cpfInput.setAttribute('readonly', true);
            cpfInput.classList.add('bg-gray-100', 'cursor-not-allowed');

            // Oculta o botão Buscar (não é necessário quando já identificado)
            const btnBuscar = document.querySelector('button[onclick="window.buscarVendedor()"]');
            if (btnBuscar) btnBuscar.classList.add('hidden');
            
            // Define o colaborador atual
            colaboradorAtual = colaborador;
            const colaboradorIdInput = document.getElementById('colaborador_vendedor_id');
            if (colaboradorIdInput) {
                colaboradorIdInput.value = colaborador.id;
            }
            
            // Mostra informações do vendedor
            const nomeVendedorInfo = document.getElementById('nome-vendedor-info');
            const infoVendedor = document.getElementById('info-vendedor');
            if (nomeVendedorInfo) {
                nomeVendedorInfo.textContent = colaborador.nome_completo;
            }
            if (infoVendedor) {
                infoVendedor.classList.remove('hidden');
            }
            
            console.log('[App] ✅ CPF do vendedor preenchido automaticamente (readonly):', cpfFormatado);
        }
    }
}

/**
 * Pré-preenche o campo de CPF do consumidor com o CPF do colaborador logado.
 * O campo permanece editável — o operador pode limpar ou trocar antes de finalizar.
 */
function preencherCpfConsumidor() {
    const colaborador = getColaboradorData();
    if (colaborador && colaborador.cpf) {
        const cpfInput = document.getElementById('consumidor_cpf');
        if (cpfInput) {
            const cpfLimpo = colaborador.cpf.replace(/[^\d]/g, '');
            const cpfFormatado = cpfLimpo.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
            cpfInput.value = cpfFormatado;
            console.log('[App] ✅ CPF do consumidor pré-preenchido automaticamente:', cpfFormatado);
        }
    }
}

function popularOpcoesParcelas() {
    const selectParcelas = document.getElementById('numero-parcelas');
    if (!selectParcelas) return;
    selectParcelas.innerHTML = '<option value="1">À vista</option>';
    for (let i = 2; i <= 24; i++) {
        const option = document.createElement('option');
        option.value = i; option.textContent = `${i}x`;
        selectParcelas.appendChild(option);
    }
}

window.buscarVendedor = async function() {
    const cpfInput = document.getElementById('vendedor_cpf_busca');
    const cpf = cpfInput.value.replace(/[^\d]/g, '');
    if (!cpf) { colaboradorAtual = null; document.getElementById('info-vendedor').classList.add('hidden'); return; }
    
    try {
        const cpfLimp = cpf.replace(/[^\d]/g, '');
        const response = await fetchWithAuth(`${API_ENDPOINTS.COLABORADOR_BUSCA_CPF}?cpf=${cpfLimp}&usuario_id=${CONFIG.ID_USUARIO_LOJA}`);
        if (response.ok) {
            const data = await response.json();
            if (data.existe && data.colaborador) {
                colaboradorAtual = data.colaborador;
                document.getElementById('nome-vendedor-info').textContent = colaboradorAtual.nome_completo;
                document.getElementById('info-vendedor').classList.remove('hidden');
                document.getElementById('colaborador_vendedor_id').value = colaboradorAtual.id;
            } else { alert('Vendedor não encontrado'); }
        }
    } catch (error) { alert('Erro ao buscar vendedor'); }
};

// 🔥 FUNÇÃO PRINCIPAL DE VENDA COM PIX ESTÁTICO INTEGRADO 🔥
// 🔥 FUNÇÃO PRINCIPAL DE VENDA COM PIX ESTÁTICO INTEGRADO 🔥
// 🔥 FUNÇÃO PRINCIPAL DE VENDA COM PIX ESTÁTICO INTEGRADO 🔥
window.confirmarPedido = async function() {
    const btnConfirmar = document.getElementById('btn-confirmar-pedido');
    btnConfirmar.disabled = true;
    btnConfirmar.textContent = 'Processando...';
    
    try {
        const usarMultiplos = document.getElementById('usar-multiplos-pagamentos')?.checked || false;
        let formaPagamentoId = null;
        let pagamentosMultiplosArray = [];
        
        if (usarMultiplos) {
            // Coleta pagamentos múltiplos
            const rows = document.querySelectorAll('#lista-pagamentos-multiplos > div');
            let soma = 0;
            
            for (const row of rows) {
                const selectForma = row.querySelector('.select-forma-pagamento');
                const inputValor = row.querySelector('.input-valor-pagamento');
                
                const fId = selectForma?.value;
                const val = parseFloat(inputValor?.value || 0);
                
                if (!fId) {
                    alert('Selecione a forma de pagamento para todas as linhas adicionadas.');
                    return;
                }
                if (val <= 0) {
                    alert('O valor de cada forma de pagamento deve ser maior que zero.');
                    return;
                }
                
                pagamentosMultiplosArray.push({
                    forma_pagamento_id: fId,
                    valor: val
                });
                soma += val;
            }
            
            if (pagamentosMultiplosArray.length === 0) {
                alert('Adicione pelo menos uma forma de pagamento.');
                return;
            }
            
            const totalVenda = parseFloat(calcularTotalCarrinho() || 0);
            if (Math.abs(soma - totalVenda) >= 0.01) {
                alert('A soma das formas de pagamento não bate com o total da venda.');
                return;
            }
            
            // Define a formaPagamentoId "principal" como a primeira da lista
            formaPagamentoId = pagamentosMultiplosArray[0].forma_pagamento_id;
        } else {
            formaPagamentoId = document.getElementById('forma-pagamento')?.value;
            if (!formaPagamentoId) { alert('Selecione uma forma de pagamento.'); return; }
        }

        // Verifica se a forma de pagamento permite parcelamento antes de pegar o valor
        const formaPagamentoSelecionada = formasPagamento.find(fp => fp.id === formaPagamentoId);
        const tipoFormaPagamento = formaPagamentoSelecionada?.tipo || '';
        const permiteParcelamento = !usarMultiplos && tipoFormaPagamento !== 'DINHEIRO' && tipoFormaPagamento !== 'PIX' && tipoFormaPagamento !== 'PIX_ESTATICO';
        
        // Se não permite parcelamento, força para 1 parcela
        const selectParcelas = document.getElementById('numero-parcelas');
        let numeroParcelas = 1;
        if (usarMultiplos) {
            numeroParcelas = 1; // Divisão de meios de pagamento ≠ parcelamento
        } else {
            numeroParcelas = parseInt(selectParcelas?.value || 1, 10);
            if (!permiteParcelamento && numeroParcelas > 1) {
                numeroParcelas = 1;
                if (selectParcelas) {
                    selectParcelas.value = '1';
                }
            }
        }
        
        // Fluxo de auto-registro do cliente se CPF e WhatsApp do consumidor forem preenchidos
        const consumidorCpfInput = document.getElementById('consumidor_cpf')?.value || '';
        const consumidorWhatsappInput = document.getElementById('consumidor_whatsapp')?.value || '';
        
        const cpfLimpo = consumidorCpfInput.replace(/\D/g, '');
        const whatsappLimpo = consumidorWhatsappInput.replace(/\D/g, '');
        
        let clienteId = null;
        
        if (cpfLimpo && whatsappLimpo) {
            const { validarCPF, formatarCPF } = await import('./utils.js');
            if (!validarCPF(cpfLimpo)) {
                alert('O CPF do consumidor informado é inválido.');
                return;
            }
            if (whatsappLimpo.length < 10) {
                alert('O WhatsApp do consumidor informado é inválido. Digite com o DDD.');
                return;
            }
            
            try {
                btnConfirmar.textContent = 'Verificando cliente...';
                const { buscarClientePorCpf, cadastrarCliente } = await import('./customer.js');
                const busca = await buscarClientePorCpf(cpfLimpo, CONFIG.ID_USUARIO_LOJA);
                
                if (busca.existe && busca.cliente) {
                    console.log('[App] Cliente com CPF já existe. Associando ao pedido:', busca.cliente);
                    clienteAtual = busca.cliente;
                    clienteId = busca.cliente.id;
                    
                    const inputClienteId = document.getElementById('cliente_id');
                    if (inputClienteId) inputClienteId.value = clienteId;
                } else {
                    console.log('[App] Cadastrando novo cliente automaticamente...');
                    btnConfirmar.textContent = 'Cadastrando cliente...';
                    
                    const dadosNovoCliente = {
                        nome_completo: `Consumidor ${formatarCPF(cpfLimpo)}`,
                        cpf: cpfLimpo,
                        telefone: whatsappLimpo,
                        senha: '123456', // Padrão mínimo exigido de 4 caracteres
                        endereco_logradouro: 'Não Informado',
                        endereco_numero: 'S/N',
                        endereco_bairro: 'Não Informado',
                        endereco_cidade: 'Não Informado',
                        endereco_estado: 'SP',
                        endereco_cep: '00000000' // Atende ao padrão de 8 dígitos numéricos
                    };
                    
                    const novoCliente = await cadastrarCliente(dadosNovoCliente);
                    console.log('[App] Cliente cadastrado automaticamente com sucesso:', novoCliente);
                    clienteAtual = novoCliente;
                    clienteId = novoCliente.id;
                    
                    const inputClienteId = document.getElementById('cliente_id');
                    if (inputClienteId) inputClienteId.value = clienteId;
                }
            } catch (error) {
                console.error('[App] Erro no fluxo de auto-registro de cliente:', error);
                alert('Erro ao processar cadastro do cliente: ' + error.message);
                return;
            }
        }
        
        // Se não foi auto-registrado, tenta recuperar o cliente selecionado manualmente
        if (!clienteId) {
            clienteId = clienteAtual?.id || document.getElementById('cliente_id')?.value || null;
        }
        
        // Para vendas parceladas, cliente é obrigatório
        if (numeroParcelas > 1 && !usarMultiplos && !clienteId) {
            alert('Para vendas parceladas, é necessário buscar e cadastrar o cliente.');
            document.getElementById('campo-cliente-parcelado').scrollIntoView({ behavior: 'smooth', block: 'center' });
            return;
        }
        
        // Lê desconto global e acréscimo diretamente do DOM (fonte de verdade) como camada extra de segurança
        const _dgInputValor = document.getElementById('input-desconto-global-valor')?.value || '0';
        const _dgValorClean = parseFloat(_dgInputValor.replace(/\./g, '').replace(',', '.')) || 0;
        const _dgTipo = document.getElementById('input-desconto-global-tipo')?.value || 'valor';
        const _dgObs = document.getElementById('input-desconto-global-obs')?.value || null;
        const _acInputValor = document.getElementById('input-acrescimo-valor')?.value || '0';
        const _acValorClean = parseFloat(_acInputValor.replace(/\./g, '').replace(',', '.')) || 0;
        const _acTipo = document.getElementById('input-acrescimo-tipo')?.value || null;

        const dadosPedido = {
            cliente_id: clienteId,
            observacoes: document.getElementById('observacoes-pedido').value || null,
            colaborador_vendedor_id: colaboradorAtual?.id || null,
            forma_pagamento_id: formaPagamentoId,
            numero_parcelas: numeroParcelas,
            data_primeiro_pagamento: permiteParcelamento && numeroParcelas > 1 ? document.getElementById('data-primeiro-pagamento')?.value || null : null,
            intervalo_dias_parcelas: permiteParcelamento && numeroParcelas > 1 ? parseInt(document.getElementById('intervalo-dias')?.value || 30, 10) : null,
            orcamento_id: orcamentoIdAtual, // ✅ NOVO: Vincula venda ao orçamento
            is_venda_direta: true, // Garante que o backend saiba que é venda direta
            confirmar_imediato: usarMultiplos ? true : undefined,
            pagamentos_multiplos: usarMultiplos ? pagamentosMultiplosArray : undefined,
            // ✅ Desconto Global explícito (fonte: DOM + estado do cart.js)
            desconto_global_valor: _dgValorClean || (getDescontoGlobal().valor || 0),
            desconto_global_tipo: _dgTipo || (getDescontoGlobal().tipo || 'valor'),
            observacao_desconto_global: _dgObs || (getDescontoGlobal().observacao || null),
            // ✅ Acréscimo explícito
            acrescimo_valor: _acValorClean || (getAcrescimo().valor || 0),
            acrescimo_tipo: _acTipo || (getAcrescimo().tipo || null),
            // CPF do consumidor final (opcional) — enviado sem pontuação (só dígitos) para o backend formatar
            cpf_consumidor: (() => {
                const val = document.getElementById('consumidor_cpf')?.value || '';
                const digitos = val.replace(/\D/g, '');
                
                // Evita preencher o CPF do consumidor com o CPF do vendedor logado
                // (previne autofill indesejado do navegador ou erros de digitação)
                const cpfVendedor = colaboradorAtual?.cpf ? colaboradorAtual.cpf.replace(/\D/g, '') : '';
                if (cpfVendedor && digitos === cpfVendedor) {
                    console.warn('[App] ⚠️ CPF informado para o consumidor é idêntico ao do vendedor logado. Ignorando.');
                    return null;
                }
                
                return digitos.length === 11 ? val.trim() : null; // envia com pontuação se válido
            })(),
            tipo_pagamento_selecionado: (() => {
                const selectFp = document.getElementById('forma-pagamento');
                const opt = selectFp?.options[selectFp.selectedIndex];
                return opt?.getAttribute('data-tipo') || null;
            })()
        };
        
        console.log('[App] 💳 dadosPedido preparado com desconto global:', {
            desconto_global_valor: dadosPedido.desconto_global_valor,
            desconto_global_tipo: dadosPedido.desconto_global_tipo,
            acrescimo_valor: dadosPedido.acrescimo_valor,
            total_carrinho: calcularTotalCarrinho()
        });

        btnConfirmar.textContent = 'Finalizando venda...';
        const carrinho = getCarrinho();
        const resultado = await finalizarPedido(dadosPedido, carrinho);
        
        console.log('[App] 🔍 DEBUG - Resultado completo do finalizarPedido:', {
            sucesso: resultado.sucesso,
            tem_dados: !!resultado.dados,
            tipo_dados: typeof resultado.dados,
            chaves_dados: resultado.dados ? Object.keys(resultado.dados) : [],
            tem_parcelas: !!resultado.dados?.parcelas,
            parcelas_tipo: typeof resultado.dados?.parcelas,
            parcelas_length: resultado.dados?.parcelas?.length || 0,
            dados_raw: resultado.dados,
            resultado_completo: resultado  // Adiciona o resultado completo para debug
        });
        
        if (resultado.sucesso && !resultado.offline) {
            // Se foi iniciado fluxo de gateway transparente (Point, Pix MP, Cartao MP, Asaas), o modal correspondente já está aberto e o polling cuidará da finalização
            if (resultado.gateway && (resultado.gateway.startsWith('mercadopago') || resultado.gateway === 'asaas')) {
                console.log('[App] ⏳ Pagamento iniciado via gateway transparente:', resultado.gateway);
                btnConfirmar.disabled = false;
                btnConfirmar.textContent = '✅ Confirmar Venda';
                fecharModal('modal-cliente-pedido');
                return;
            }

            // ✅ NOVO FLUXO: NÃO confirma recebimento imediatamente
            // Confirmação só acontece quando usuário clicar em "Confirmar Recebimento"
            
            // Tenta extrair o ID de várias fontes possíveis na resposta
            const vendaId = resultado.dados?.id || 
                           resultado.dados?.data?.id || 
                           resultado.dados?.venda?.id || 
                           resultado.dados?.data?.venda?.id || 
                           resultado.id;
            
            if (!vendaId) {
                console.error('[App] ❌ ID da venda não encontrado no resultado', resultado);
                alert('Erro: ID da venda não encontrado. Verifique o console para mais detalhes.');
                btnConfirmar.disabled = false;
                btnConfirmar.textContent = '✅ Confirmar Venda';
                return;
            }

            // Se for pagamento múltiplo, já foi confirmado no backend (via confirmar_imediato: true)
            if (usarMultiplos) {
                console.log('[App] ✅ Venda com múltiplos pagamentos finalizada e confirmada!');
                
                // Verifica se há pagamento via PIX/PIX_ESTATICO na divisão
                const pixPayment = pagamentosMultiplosArray.find(p => {
                    const fp = formasPagamento.find(f => f.id == p.forma_pagamento_id);
                    return fp && (fp.tipo === 'PIX' || fp.tipo === 'PIX_ESTATICO');
                });
                
                if (pixPayment) {
                    console.log('[App] 🟢 Pagamento PIX detectado na divisão. Mostrando modal PIX...');
                    const valorPix = parseFloat(pixPayment.valor);
                    
                    // Gera TxID limpo
                    const now = new Date();
                    const dia = String(now.getDate()).padStart(2, '0');
                    const mes = String(now.getMonth() + 1).padStart(2, '0');
                    const ano = now.getFullYear();
                    const hora = String(now.getHours()).padStart(2, '0');
                    const min = String(now.getMinutes()).padStart(2, '0');
                    const txId = `VendaDireta${dia}${mes}${ano}${hora}${min}`;
                    
                    const dadosPedidoCompleto = {
                        ...dadosPedido,
                        venda_id: vendaId,
                        venda_dados_completos: resultado.dados?.data || resultado.dados,
                        emitir_fiscal: document.getElementById('emitir-fiscal')?.checked || false,
                        itens: carrinho,
                        valorTotal: calcularTotalCarrinho()
                    };
                    
                    await window.mostrarModalPixEstatico(valorPix, txId, dadosPedidoCompleto, CONFIG.ID_USUARIO_LOJA);
                    fecharModal('modal-cliente-pedido');
                    
                    // Restaura botão
                    btnConfirmar.disabled = false;
                    btnConfirmar.textContent = '✅ Confirmar Venda';
                    return;
                }
                
                // Sem PIX: Finaliza diretamente
                sessionStorage.setItem('venda_confirmada_comprovante', JSON.stringify({
                    venda: resultado.dados?.data || resultado.dados,
                    dadosPedido: dadosPedido,
                    carrinho: carrinho,
                    formaPagamento: 'Múltiplas Formas'
                }));
                
                await limparCarrinho();
                fecharModal('modal-cliente-pedido');
                window.location.reload();
                return;
            }

            // Verifica o tipo de pagamento para decidir o fluxo
            const formaPagamentoSelecionada = formasPagamento.find(fp => fp.id == formaPagamentoId);
            const tipoPagamento = dadosPedido.tipo_pagamento_selecionado || formaPagamentoSelecionada?.tipo || '';
            const nomePagamento = (formaPagamentoSelecionada?.nome || '').toLowerCase();
            const ehPixMp = tipoPagamento === 'PIX_MERCADOPAGO' || (tipoPagamento === 'PIX' && (window.GATEWAY_CONFIG?.habilitado && window.GATEWAY_CONFIG?.gateway === 'mercadopago')) || nomePagamento.includes('mercado');
            const isPix = !ehPixMp && (tipoPagamento === 'PIX' || tipoPagamento === 'PIX_ESTATICO');
            const isDinheiro = tipoPagamento === 'DINHEIRO';
            const isVista = dadosPedido.numero_parcelas === 1;

            // PIX ESTÁTICO: Mostra modal PIX e aguarda confirmação do usuário
            if (isPix && isVista) {
                console.log('[App] 🟢 Venda PIX à vista detectada. Mostrando modal de confirmação...');
                
                const valorTotal = calcularTotalCarrinho();
                
                // Gera TxID limpo: VendaDireta + DDMMYYYY + HHMM
                const now = new Date();
                const dia = String(now.getDate()).padStart(2, '0');
                const mes = String(now.getMonth() + 1).padStart(2, '0');
                const ano = String(now.getFullYear());
                const hora = String(now.getHours()).padStart(2, '0');
                const minuto = String(now.getMinutes()).padStart(2, '0');
                const txId = `VendaDireta${dia}${mes}${ano}${hora}${minuto}`;

                // Obtém dados do acréscimo
                const acrescimo = getAcrescimo();
                const dadosAcrescimo = {
                    acrescimo_valor: acrescimo.valor || 0,
                    acrescimo_tipo: acrescimo.tipo || null,
                    observacao_acrescimo: acrescimo.observacao || null
                };

                // Abre o Modal PIX - NÃO limpa carrinho ainda, NÃO confirma recebimento
                await mostrarModalPixEstatico(valorTotal, txId, {
                    ...dadosPedido,
                    ...dadosAcrescimo, // ✅ Adiciona dados do acréscimo explicitamente
                    venda_id: vendaId,
                    emitir_fiscal: document.getElementById('emitir-fiscal')?.checked || false, // ✅ NOVO: Repassa flag para o modal
                    itens: carrinho,
                    valorTotal: valorTotal
                }, CONFIG.ID_USUARIO_LOJA);
                
                // Fecha modal de pedido mas mantém carrinho
                fecharModal('modal-cliente-pedido');
                
                // Restaura botão
                btnConfirmar.disabled = false;
                btnConfirmar.textContent = '✅ Confirmar Venda';
                return; // Encerra aqui - confirmação será feita quando usuário clicar em "Confirmar Recebimento"
            }

            // DINHEIRO: Mostra modal de confirmação similar ao PIX
            if (isDinheiro && isVista) {
                console.log('[App] 💵 Venda DINHEIRO à vista detectada. Mostrando modal de confirmação...');
                
                const valorTotal = calcularTotalCarrinho();
                
                // Obtém dados do acréscimo (se já não pegou)
                const acrescimo = getAcrescimo();
                const dadosAcrescimo = {
                    acrescimo_valor: acrescimo.valor || 0,
                    acrescimo_tipo: acrescimo.tipo || null,
                    observacao_acrescimo: acrescimo.observacao || null
                };

                // Mostra modal de confirmação para dinheiro
                await mostrarModalDinheiro(valorTotal, {
                    ...dadosPedido,
                    ...dadosAcrescimo, // ✅ Adiciona dados do acréscimo explicitamente
                    venda_id: vendaId,
                    emitir_fiscal: document.getElementById('emitir-fiscal')?.checked || false, // ✅ NOVO: Repassa flag para o modal
                    itens: carrinho,
                    valorTotal: valorTotal
                });
                
                // Fecha modal de pedido mas mantém carrinho
                fecharModal('modal-cliente-pedido');
                
                // Restaura botão
                btnConfirmar.disabled = false;
                btnConfirmar.textContent = '✅ Confirmar Venda';
                return; // Encerra aqui - confirmação será feita quando usuário clicar em "Confirmar Recebimento"
                }
                
            // Outros pagamentos (cartão, boleto, etc): Confirma recebimento imediatamente
            console.log('[App] 🔄 Confirmando recebimento da venda:', vendaId);
            
            try {
                // Chama endpoint de confirmação de recebimento
                const { API_ENDPOINTS } = await import('./config.js');
                const { getToken } = await import('./storage.js');
                const token = await getToken();

                const headers = {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json'
                };

                if (token) {
                    headers['Authorization'] = `Bearer ${token}`;
                }

                const response = await fetch(API_ENDPOINTS.PEDIDO_CONFIRMAR_RECEBIMENTO, {
                    method: 'POST',
                    headers: headers,
                    body: JSON.stringify({ 
                        venda_id: vendaId,
                        emitir_fiscal: document.getElementById('emitir-fiscal')?.checked || false // ✅ NOVO: Envia flag para emissão fiscal
                    })
                });

                if (!response.ok) {
                    const errorText = await response.text();
                    throw new Error(`Erro ao confirmar recebimento: ${response.status} - ${errorText}`);
                            }

                const vendaConfirmada = await response.json();
                console.log('[App] ✅ Recebimento confirmado com sucesso!', vendaConfirmada);
                
                // ✅ NOVO: Recarrega página PRIMEIRO para atualizar estoques
                console.log('[App] 🔄 Recarregando página para atualizar estoques...');
                
                // Salva dados da venda no sessionStorage para exibir comprovante após reload
                sessionStorage.setItem('venda_confirmada_comprovante', JSON.stringify({
                    venda: vendaConfirmada?.data || vendaConfirmada,
                    dadosPedido: dadosPedido,
                    carrinho: carrinho,
                    formaPagamento: formaPagamentoSelecionada?.nome || 'Não informado'
                }));
                
                // Limpa carrinho antes do reload
                await limparCarrinho();
                fecharModal('modal-cliente-pedido');
                
                // Recarrega página imediatamente
                window.location.reload();
                
            } catch (error) {
                console.error('[App] ❌ Erro ao confirmar recebimento:', error);
                alert('Erro ao confirmar recebimento: ' + error.message);
                btnConfirmar.disabled = false;
                btnConfirmar.textContent = '✅ Confirmar Venda';
                return;
            }
        } else if (resultado.sucesso && resultado.offline) {
            // Offline: venda salva localmente
            alert(resultado.mensagem || 'Venda salva localmente. Será enviada quando a conexão for restaurada.');
            atualizarBadgeSincronizacao(); // ✅ NOVO: Atualiza badge após salvar offline
            limparCarrinho();
            fecharModal('modal-cliente-pedido');
            btnConfirmar.disabled = false;
            btnConfirmar.textContent = '✅ Confirmar Venda';
        } else {
            alert(`Erro: ${resultado.mensagem}`);
            btnConfirmar.disabled = false;
            btnConfirmar.textContent = '✅ Confirmar Venda';
        }
    } catch (error) {
        console.error('Erro:', error);
        alert(`Erro ao finalizar venda: ${error.message}`);
    } finally {
        // Só reabilita se não tiver aberto o modal PIX (que reabilita antes do return)
        if (document.getElementById('modal-pix-estatico').classList.contains('hidden')) {
            btnConfirmar.disabled = false;
            btnConfirmar.textContent = '✅ Confirmar Venda';
        }
    }
};

function abrirModal(id) { document.getElementById(id)?.classList.remove('hidden'); document.getElementById(id)?.classList.add('flex'); }

// ==========================================================================
// ✅ LIGHTBOX (GALERIA DE FOTOS AMPLIADA)
// ==========================================================================

let galeriaAtual = {
    fotos: [],
    index: 0
};

window.abrirGaleria = function(idx, fotosJson) {
    try {
        const fotos = typeof fotosJson === 'string' ? JSON.parse(fotosJson) : fotosJson;
        if (!fotos || fotos.length === 0) return;
        
        galeriaAtual.fotos = fotos;
        galeriaAtual.index = idx || 0;
        
        const modal = document.getElementById('modal-galeria');
        if (modal) {
            modal.classList.remove('hidden');
            modal.classList.add('flex');
            document.body.style.overflow = 'hidden'; // Bloqueia scroll
            atualizarGaleria();
        }
    } catch (e) {
        console.error('[Lightbox] Erro ao abrir galeria:', e);
    }
};

function atualizarGaleria() {
    const img = document.getElementById('img-ampliada');
    const contador = document.getElementById('contador-galeria');
    const foto = galeriaAtual.fotos[galeriaAtual.index];
    
    if (foto && foto.arquivo_path) {
        const arquivoPath = foto.arquivo_path.replace(/^\//, '');
        const baseUrl = CONFIG.URL_BASE_WEB.replace(/\/$/, '');
        img.src = `${baseUrl}/${arquivoPath}`;
        contador.textContent = `${galeriaAtual.index + 1} / ${galeriaAtual.fotos.length}`;
        
        // Controle de visibilidade das setas
        const btnPrev = document.getElementById('modal-prev');
        const btnNext = document.getElementById('modal-next');
        if (galeriaAtual.fotos.length <= 1) {
            if (btnPrev) btnPrev.classList.add('hidden');
            if (btnNext) btnNext.classList.add('hidden');
        } else {
            if (btnPrev) btnPrev.classList.remove('hidden');
            if (btnNext) btnNext.classList.remove('hidden');
        }
    }
}

window.navegarGaleria = function(direcao, event) {
    if (event) event.stopPropagation();
    galeriaAtual.index += direcao;
    
    if (galeriaAtual.index < 0) galeriaAtual.index = galeriaAtual.fotos.length - 1;
    if (galeriaAtual.index >= galeriaAtual.fotos.length) galeriaAtual.index = 0;
    
    const img = document.getElementById('img-ampliada');
    if (img) {
        img.style.opacity = '0.3';
        img.style.transform = 'scale(0.95)';
        setTimeout(() => {
            atualizarGaleria();
            img.style.opacity = '1';
            img.style.transform = 'scale(1)';
        }, 150);
    }
};

window.fecharGaleria = function() {
    const modal = document.getElementById('modal-galeria');
    if (modal) {
        modal.classList.add('hidden');
        modal.classList.remove('flex');
        document.body.style.overflow = ''; // Libera scroll
    }
};

// Teclado
document.addEventListener('keydown', (e) => {
    const modal = document.getElementById('modal-galeria');
    if (modal && !modal.classList.contains('hidden')) {
        if (e.key === 'Escape') fecharGaleria();
        if (e.key === 'ArrowLeft') navegarGaleria(-1);
        if (e.key === 'ArrowRight') navegarGaleria(1);
    }
});
function fecharModal(id) { document.getElementById(id)?.classList.add('hidden'); document.getElementById(id)?.classList.remove('flex'); }

window.abrirModal = abrirModal;
window.fecharModal = fecharModal;

function inicializarEventListeners() {
    document.getElementById('btn-abrir-carrinho')?.addEventListener('click', window.abrirCarrinho);
    document.getElementById('btn-finalizar-pedido')?.addEventListener('click', window.abrirModalPedido);
    document.querySelectorAll('[data-mask="cpf"]').forEach(i => i.addEventListener('input', e => maskCPF(e.target)));
    document.querySelectorAll('[data-mask="phone"]').forEach(i => i.addEventListener('input', e => maskPhone(e.target)));
    document.querySelectorAll('[data-mask="cep"]').forEach(i => i.addEventListener('input', e => maskCEP(e.target)));
    document.querySelectorAll('.modal-overlay').forEach(m => m.addEventListener('click', e => { if (e.target === m) fecharModal(m.id); }));
    
    // Listener para mudança no número de parcelas
    const selectParcelas = document.getElementById('numero-parcelas');
    if (selectParcelas) {
        selectParcelas.addEventListener('change', function() {
            const numeroParcelas = parseInt(this.value, 10) || 1;
            const campoDataPrimeiroPagamento = document.getElementById('campo-data-primeiro-pagamento');
            const campoIntervaloParcelas = document.getElementById('campo-intervalo-parcelas');
            
            const campoCliente = document.getElementById('campo-cliente-parcelado');
            
            if (numeroParcelas > 1) {
                if (campoDataPrimeiroPagamento) {
                    campoDataPrimeiroPagamento.classList.remove('hidden');
                }
                if (campoIntervaloParcelas) {
                    campoIntervaloParcelas.classList.remove('hidden');
                }
                // Mostra campo de cliente para vendas parceladas
                if (campoCliente) {
                    campoCliente.classList.remove('hidden');
                }
            } else {
                if (campoDataPrimeiroPagamento) {
                    campoDataPrimeiroPagamento.classList.add('hidden');
                }
                if (campoIntervaloParcelas) {
                    campoIntervaloParcelas.classList.add('hidden');
                }
                // Oculta campo de cliente para vendas à vista
                if (campoCliente) {
                    campoCliente.classList.add('hidden');
                    clienteAtual = null;
                    setClienteAtual(null);
                    document.getElementById('cliente_id').value = '';
                    document.getElementById('info-cliente').classList.add('hidden');
                    document.getElementById('msg-cadastrar-cliente').classList.add('hidden');
                }
            }
        });
    }

    // ✅ NOVO: Listener para pagamentos confirmados via Polling (PIX/Point)
    window.addEventListener('pagamentoConfirmado', async (event) => {
        const { pedidoId, gateway, originalDadosPedido } = event.detail || {};
        console.log(`[App] 🔔 Evento de pagamento confirmado recebido: ${pedidoId} (${gateway})`);
        
        try {
            // 1. Limpa carrinho
            limparCarrinho();
            atualizarBadgeCarrinho();
            renderizarCarrinho();
            
            // 2. Fecha modal de pedido (o modal de status já foi fechado pelo polling)
            if (typeof fecharModal === 'function') {
                fecharModal('modal-cliente-pedido');
            } else {
                document.getElementById('modal-cliente-pedido')?.classList.add('hidden');
            }

            // 3. Gera e exibe o comprovante
            const itensComprovante = originalDadosPedido?.itens || originalDadosPedido?.carrinho || [];
            const mapaGatewayNome = {
                mercadopago_pix: 'PIX Mercado Pago',
                mercadopago_cartao: 'Cartão Mercado Pago',
                mercadopago_point: 'Maquininha Mercado Pago',
                mercadopago_wallet: 'Carteira Digital Mercado Pago',
                asaas: 'Asaas'
            };
            const fpEncontrada = originalDadosPedido?.forma_pagamento_id && Array.isArray(window.formasPagamento)
                ? window.formasPagamento.find(f => String(f.id) === String(originalDadosPedido.forma_pagamento_id))?.nome
                : null;
            const idFinalComprovante = pedidoId || originalDadosPedido?.venda_id || originalDadosPedido?.id || null;
            const dadosComprovanteFinal = {
                ...(originalDadosPedido || {}),
                id: idFinalComprovante,
                venda_id: idFinalComprovante,
                forma_pagamento: originalDadosPedido?.forma_pagamento || fpEncontrada || mapaGatewayNome[gateway] || 'Pagamento Confirmado'
            };
            
            if (window.gerarComprovanteVenda) {
                console.log('[App] 📄 Abrindo comprovante automático...', { idFinalComprovante, forma: dadosComprovanteFinal.forma_pagamento });
                await window.gerarComprovanteVenda(itensComprovante, dadosComprovanteFinal);
            } else {
                console.warn('[App] ⚠️ Função gerarComprovanteVenda não encontrada no window');
                alert('Venda confirmada! Por favor, recarregue a página para ver o comprovante.');
            }
        } catch (error) {
            console.error('[App] Erro ao processar confirmação automática:', error);
        }
    });

    // Listeners de múltiplas formas de pagamento
    const usarMultiplos = document.getElementById('usar-multiplos-pagamentos');
    const containerMultiplos = document.getElementById('container-multiplos-pagamentos');
    const containerUnico = document.getElementById('container-pagamento-unico');
    
    if (usarMultiplos) {
        usarMultiplos.addEventListener('change', function() {
            if (this.checked) {
                containerMultiplos?.classList.remove('hidden');
                containerUnico?.classList.add('hidden');
                document.getElementById('campo-data-primeiro-pagamento')?.classList.add('hidden');
                document.getElementById('campo-intervalo-parcelas')?.classList.add('hidden');
                document.getElementById('campo-cliente-parcelado')?.classList.add('hidden');
                
                const lista = document.getElementById('lista-pagamentos-multiplos');
                if (lista) {
                    lista.innerHTML = '';
                    window.adicionarLinhaPagamentoMultiplo();
                }
            } else {
                containerMultiplos?.classList.add('hidden');
                containerUnico?.classList.remove('hidden');
                
                const selectParcelas = document.getElementById('numero-parcelas');
                if (selectParcelas && parseInt(selectParcelas.value, 10) > 1) {
                    document.getElementById('campo-data-primeiro-pagamento')?.classList.remove('hidden');
                    document.getElementById('campo-intervalo-parcelas')?.classList.remove('hidden');
                    document.getElementById('campo-cliente-parcelado')?.classList.remove('hidden');
                }
                
                // Re-habilita botão de confirmação caso estivesse travado
                const btnConfirmar = document.getElementById('btn-confirmar-pedido');
                if (btnConfirmar) btnConfirmar.disabled = false;
            }
        });
    }
    
    const btnAddForma = document.getElementById('btn-adicionar-forma-pagamento');
    if (btnAddForma) {
        btnAddForma.addEventListener('click', function() {
            window.adicionarLinhaPagamentoMultiplo();
        });
    }
}

// ==========================================================================
// BUSCA E CADASTRO DE CLIENTE (para vendas parceladas)
// ==========================================================================

window.buscarClienteVendaDireta = async function() {
    const cpfInput = document.getElementById('cliente-cpf-busca');
    if (!cpfInput) {
        alert('Campo de CPF do cliente não encontrado');
        return;
    }
    const cpf = cpfInput.value.replace(/[^\d]/g, '');
    
    if (!validarCPF(cpf)) {
        alert('CPF inválido');
        return;
    }
    
    try {
        const resultado = await buscarClientePorCpf(cpf, CONFIG.ID_USUARIO_LOJA);
        
        if (resultado.existe && resultado.cliente) {
            clienteAtual = resultado.cliente;
            setClienteAtual(resultado.cliente);
            
            const nomeCliente = clienteAtual.nome_completo || clienteAtual.nome || 'Cliente encontrado';
            document.getElementById('nome-cliente-info').textContent = nomeCliente;
            document.getElementById('info-cliente').classList.remove('hidden');
            document.getElementById('msg-cadastrar-cliente').classList.add('hidden');
            
            const clienteId = clienteAtual.id || clienteAtual.cliente?.id;
            const inputClienteId = document.getElementById('cliente_id');
            if (inputClienteId && clienteId) {
                inputClienteId.value = clienteId;
            }
            
            console.log('[App] ✅ Cliente encontrado:', clienteAtual);
        } else {
            // Cliente não encontrado - mostra opção de cadastro
            clienteAtual = null;
            setClienteAtual(null);
            document.getElementById('info-cliente').classList.add('hidden');
            document.getElementById('msg-cadastrar-cliente').classList.remove('hidden');
            
            // Preenche CPF no modal de cadastro
            const cadastroCpf = document.getElementById('cadastro-cpf');
            if (cadastroCpf) {
                cadastroCpf.value = cpfInput.value;
            }
            
            console.log('[App] ⚠️ Cliente não encontrado');
        }
    } catch (error) {
        console.error('[App] Erro ao buscar cliente:', error);
        alert('Erro ao buscar cliente: ' + error.message);
    }
};

window.abrirModalCadastroCliente = function() {
    const cpfInput = document.getElementById('cliente-cpf-busca');
    const cadastroCpf = document.getElementById('cadastro-cpf');
    
    // Preenche CPF se já foi buscado
    if (cpfInput && cadastroCpf) {
        cadastroCpf.value = cpfInput.value;
    }
    
    fecharModal('modal-cliente-pedido');
    abrirModal('modal-cadastro-cliente');
};

window.salvarClienteVendaDireta = async function() {
    const form = document.getElementById('form-cadastro-cliente');
    if (!form) return;
    
    const btnSalvar = document.getElementById('btn-salvar-cliente');
    btnSalvar.disabled = true;
    btnSalvar.textContent = 'Salvando...';
    
    try {
        const formData = new FormData(form);
        const dadosCliente = {
            nome_completo: formData.get('nome_completo'),
            cpf: formData.get('cpf'),
            telefone: formData.get('telefone'),
            email: formData.get('email') || null,
            senha: formData.get('senha'),
            endereco_logradouro: formData.get('endereco_logradouro'),
            endereco_numero: formData.get('endereco_numero'),
            endereco_complemento: formData.get('endereco_complemento') || null,
            endereco_bairro: formData.get('endereco_bairro'),
            endereco_cidade: formData.get('endereco_cidade'),
            endereco_estado: formData.get('endereco_estado')?.toUpperCase() || null,
            endereco_cep: formData.get('endereco_cep') || null,
        };
        
        const cliente = await cadastrarCliente(dadosCliente);
        
        clienteAtual = cliente;
        setClienteAtual(cliente);
        
        // Preenche campos no modal de pedido
        const inputClienteId = document.getElementById('cliente_id');
        if (inputClienteId) {
            inputClienteId.value = cliente.id;
        }
        
        const nomeClienteInfo = document.getElementById('nome-cliente-info');
        if (nomeClienteInfo) {
            nomeClienteInfo.textContent = cliente.nome_completo;
        }
        
        document.getElementById('info-cliente').classList.remove('hidden');
        document.getElementById('msg-cadastrar-cliente').classList.add('hidden');
        
        fecharModal('modal-cadastro-cliente');
        
        // Preenche CPF no campo de busca
        const cpfBusca = document.getElementById('cliente-cpf-busca');
        if (cpfBusca) {
            const cpfFormatado = formatarCPF(cliente.cpf);
            cpfBusca.value = cpfFormatado;
        }
        
        // Fecha modal de cadastro e volta para o modal de pedido
        fecharModal('modal-cadastro-cliente');
        abrirModal('modal-cliente-pedido');
        
        alert('Cliente cadastrado com sucesso!');
        
    } catch (error) {
        console.error('[App] Erro ao cadastrar cliente:', error);
        alert('Erro ao cadastrar cliente: ' + error.message);
    } finally {
        btnSalvar.disabled = false;
        btnSalvar.textContent = 'Salvar Cliente';
    }
};

/**
 * Inicializa monitoramento de status online/offline
 */
function inicializarMonitoramentoRede() {
    const htmlTag = document.documentElement;
    
    function atualizarStatusOnline() {
        const isOnline = navigator.onLine;
        
        // Remove ambas as classes primeiro
        htmlTag.classList.remove('online', 'offline');
        
        if (isOnline) {
            htmlTag.classList.add('online');
            console.log('[Network] ✅ Status: ONLINE');
        } else {
            htmlTag.classList.add('offline');
            console.log('[Network] ⚠️ Status: OFFLINE');
        }
    }
    
    // Verifica status inicial imediatamente
    atualizarStatusOnline();
    
    // Adiciona listeners para mudanças de status
    window.addEventListener('online', async () => {
        // Atualiza cache de formas de pagamento quando voltar online
        try {
            console.log('[App] 🔄 Conexão restaurada: atualizando cache de formas de pagamento...');
            const formas = await carregarFormasPagamento(CONFIG.ID_USUARIO_LOJA);
            if (formas.length > 0) {
                console.log('[App] ✅ Cache de formas de pagamento atualizado');
                // Se o modal de pedido estiver aberto, atualiza as opções
                const modalPedido = document.getElementById('modal-cliente-pedido');
                if (modalPedido && !modalPedido.classList.contains('hidden')) {
                    popularFormasPagamento(formas, false);
                }
            }
        } catch (error) {
            console.warn('[App] ⚠️ Erro ao atualizar cache de formas de pagamento:', error);
        }
        atualizarStatusOnline();
        console.log('[Network] 🌐 Conexão restaurada');
    });
    
    window.addEventListener('offline', () => {
        atualizarStatusOnline();
        console.log('[Network] 📴 Conexão perdida');
    });
    
    // Verificação adicional: atualiza periodicamente (a cada 5 segundos) para garantir
    // Isso ajuda em casos onde navigator.onLine pode estar desatualizado
    setInterval(() => {
        atualizarStatusOnline();
    }, 5000);
}

/**
 * Verifica se há comprovante salvo no sessionStorage para exibir após reload
 */
async function verificarComprovantePosReload() {
    try {
        const dadosSalvos = sessionStorage.getItem('venda_confirmada_comprovante');
        if (!dadosSalvos) {
            return; // Não há comprovante para exibir
        }
        
        const dados = JSON.parse(dadosSalvos);
        sessionStorage.removeItem('venda_confirmada_comprovante'); // Remove para não exibir novamente
        
        console.log('[App] 📋 Exibindo comprovante após reload...', dados);
        
        // Aguarda um pouco para garantir que a página carregou completamente
        await new Promise(resolve => setTimeout(resolve, 500));
        
        // Importa função de comprovante
        const { gerarComprovanteVenda } = await import('./pix.js?v=20261202_v2');
        
        // Desembrulha envelope { success, data: { id, ... } } retornado por /api/pedido/confirmar-recebimento
        const vendaObj = dados.venda?.data || dados.venda?.venda || dados.venda || {};
        const vendaIdFinal =
            vendaObj.id ||
            vendaObj.venda_id ||
            dados.dadosPedido?.venda_id ||
            dados.dadosPedido?.id ||
            null;

        // Gera e exibe o comprovante
        await gerarComprovanteVenda(dados.carrinho, {
            ...dados.dadosPedido,
            venda: vendaObj, // Passa objeto real da venda (incluindo acréscimos e ID)
            id: vendaIdFinal,
            venda_id: vendaIdFinal,
            itens: dados.carrinho,
            valorTotal: vendaObj.valor_total || dados.dadosPedido?.valorTotal,
            forma_pagamento: dados.formaPagamento || vendaObj.formaPagamento?.nome || dados.dadosPedido?.forma_pagamento,
            parcelas: vendaObj.parcelas || dados.dadosPedido?.parcelas || null,
            cliente: vendaObj.cliente || dados.dadosPedido?.cliente || null
        });
        
    } catch (error) {
        console.error('[App] ❌ Erro ao exibir comprovante após reload:', error);
    }
}

/**
 * Mostra modal de confirmação para pagamento em DINHEIRO
 */
async function mostrarModalDinheiro(valorTotal, dadosPedido) {
    const { formatarMoeda } = await import('./utils.js');
    
    // Armazena dados do pedido globalmente
    window.dadosPedidoDinheiro = {
        ...dadosPedido,
        valorTotal: valorTotal
    };
    
    // Atualiza valores no modal
    const modal = document.getElementById('modal-dinheiro');
    if (!modal) {
        console.error('[App] ❌ Modal de dinheiro não encontrado');
        return;
    }
    
    document.getElementById('dinheiro-valor').textContent = formatarMoeda(valorTotal);
    
    // Mostra o modal
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.body.style.overflow = 'hidden';
}

/**
 * Confirma recebimento de pagamento em DINHEIRO
 */
window.confirmarRecebimentoDinheiro = async function() {
    if (!window.dadosPedidoDinheiro) {
        alert('Erro: Dados do pedido não encontrados. Por favor, recarregue a página.');
        return;
    }
    
    const vendaId = window.dadosPedidoDinheiro.venda_id;
    
    if (!vendaId) {
        alert('Erro: ID da venda não encontrado. A venda pode não ter sido criada corretamente.');
        return;
    }
    
    console.log('[Dinheiro] 🔄 Confirmando recebimento da venda:', vendaId);
    
    try {
        const { API_ENDPOINTS } = await import('./config.js');
        const { getToken } = await import('./storage.js');
        const token = await getToken();
        
        // Confirmação via API
        const response = await fetchWithAuth(API_ENDPOINTS.PEDIDO_CONFIRMAR_RECEBIMENTO, {
            method: 'POST',
            body: JSON.stringify({
                venda_id: vendaId,
                emitir_fiscal: window.dadosPedidoDinheiro.emitir_fiscal || false, // ✅ NOVO: Repassa flag para emissão fiscal
                forma_pagamento_id: window.dadosPedidoDinheiro.forma_pagamento_id,
                valor_pago: window.dadosPedidoDinheiro.valorTotal
            })
        });

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Erro ao confirmar recebimento: ${response.status} - ${errorText}`);
        }

        const responseJson = await response.json();
        const vendaConfirmada = responseJson.dados || responseJson.data || responseJson;
        console.log('[Dinheiro] ✅ Recebimento confirmado com sucesso!', vendaConfirmada);
        
        // Recupera carrinho
        const { getCarrinho } = await import('./cart.js');
        let carrinho = getCarrinho();
        if (carrinho.length === 0 && window.dadosPedidoDinheiro.itens) {
            carrinho = window.dadosPedidoDinheiro.itens;
        }
        
        // Salva dados para exibir comprovante após reload
        sessionStorage.setItem('venda_confirmada_comprovante', JSON.stringify({
            venda: vendaConfirmada,
            dadosPedido: window.dadosPedidoDinheiro,
            carrinho: carrinho,
            formaPagamento: 'Dinheiro'
        }));
        
        // Limpa carrinho
        const { limparCarrinho } = await import('./cart.js');
        await limparCarrinho();
        
        // Fecha modal
        const modal = document.getElementById('modal-dinheiro');
        if (modal) {
            modal.classList.add('hidden');
            modal.classList.remove('flex');
        }
        document.body.style.overflow = '';
        
        // Limpa dados
        window.dadosPedidoDinheiro = null;
        
        // ✅ Reload da página PRIMEIRO, comprovante será exibido após reload
        console.log('[Dinheiro] 🔄 Recarregando página para atualizar estoques...');
        window.location.reload();
        
    } catch (error) {
        console.error('[Dinheiro] ❌ Erro ao confirmar recebimento:', error);
        alert('Erro ao confirmar recebimento: ' + error.message);
    }
};

/**
 * Fecha modal de dinheiro
 */
window.fecharModalDinheiro = function() {
    const modal = document.getElementById('modal-dinheiro');
    if (modal) {
        modal.classList.add('hidden');
        modal.classList.remove('flex');
        document.body.style.overflow = '';
    }
    window.dadosPedidoDinheiro = null;
};

/**
 * Formata input como moeda (R$)
 */
window.formatarMoedaInput = function(input) {
    let valor = input.value.replace(/\D/g, '');
    if (!valor) {
        input.value = '';
        atualizarAcrescimo();
        return;
    }
    valor = (parseInt(valor) / 100).toFixed(2) + '';
    valor = valor.replace('.', ',');
    valor = valor.replace(/(\d)(?=(\d{3})+(?!\d))/g, '$1.');
    input.value = valor;
    
    // Atualiza o acréscimo no carrinho
    atualizarAcrescimo();
};

/**
 * Alterna visibilidade da seção de acréscimos
 */
window.toggleAcrescimos = function() {
    const container = document.getElementById('container-acrescimos');
    const seta = document.getElementById('seta-acrescimo');
    
    if (container.classList.contains('hidden')) {
        container.classList.remove('hidden');
        seta.style.transform = 'rotate(180deg)';
    } else {
        container.classList.add('hidden');
        seta.style.transform = 'rotate(0deg)';
    }
};

/**
 * Atualiza dados do acréscimo no carrinho
 */
function atualizarAcrescimo() {
    const valorInput = document.getElementById('input-acrescimo-valor')?.value || '0,00';
    const tipo = document.getElementById('input-acrescimo-tipo')?.value || ''; // Verifica se o ID está correto
    const obs = document.getElementById('input-acrescimo-obs')?.value || '';
    
    // Converte valor
    let valor = valorInput.replace(/\./g, '').replace(',', '.');
    valor = parseFloat(valor) || 0;
    
    setAcrescimo(valor, tipo, obs);
    
    // Atualiza total visualmente
    const total = calcularTotalCarrinho();
    const elTotal = document.getElementById('valor-total-carrinho');
    if (elTotal) {
        // Formata moeda
        const valorFormatado = total.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        elTotal.textContent = valorFormatado;
    }
}

// ==========================================================================
// SUPORTE A CÓDIGO DE BARRAS / SCANNER
// ==========================================================================

let html5QrCode = null;

/**
 * Abre o modal e inicia o scanner da câmera
 */
window.abrirScannerCamera = function() {
    const modal = document.getElementById('modal-scanner');
    if (!modal) return;
    
    modal.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    
    const feedback = document.getElementById('scanner-feedback');
    if (feedback) feedback.classList.add('hidden');

    if (!html5QrCode) {
        html5QrCode = new Html5Qrcode("reader");
    }
    
    const config = { 
        fps: 10, 
        qrbox: { width: 250, height: 150 },
        aspectRatio: 1.0
    };

    html5QrCode.start(
        { facingMode: "environment" }, 
        config, 
        onScanSuccess
    ).catch(err => {
        console.error("[Scanner] Erro ao iniciar câmera:", err);
        alert("Não foi possível acessar a câmera. Verifique as permissões.");
        window.fecharScannerCamera();
    });
};

/**
 * Fecha o modal e para o scanner
 */
window.fecharScannerCamera = function() {
    const modal = document.getElementById('modal-scanner');
    if (modal) {
        modal.classList.add('hidden');
        document.body.style.overflow = '';
    }
    
    if (html5QrCode && html5QrCode.isScanning) {
        html5QrCode.stop().catch(err => console.error("[Scanner] Erro ao parar:", err));
    }
};

/**
 * Callback quando um código é lido com sucesso pela câmera
 */
async function onScanSuccess(decodedText, decodedResult) {
    console.log(`[Scanner] Código detectado: ${decodedText}`);
    
    // Feedback visual
    const feedback = document.getElementById('scanner-feedback');
    if (feedback) {
        feedback.textContent = `Lido: ${decodedText}`;
        feedback.classList.remove('hidden', 'text-red-500');
        feedback.classList.add('text-green-600');
    }

    // Para o scanner e fecha o modal
    window.fecharScannerCamera();
    
    // Preenche a busca e dispara a filtragem
    const inputBusca = document.getElementById('busca-produto');
    if (inputBusca) {
        inputBusca.value = decodedText;
        await filtrarProdutos();
    }
}

/**
 * Listener global para leitores de código de barras (USB/Bluetooth)
 * que funcionam como emuladores de teclado.
 */
function inicializarLeitorUSB() {
    let barcodeAccumulator = "";
    let lastKeyTime = Date.now();

    window.addEventListener("keydown", (e) => {
        const currentTime = Date.now();
        
        // Se o tempo entre as teclas for muito curto, provavelmente é um leitor de código de barras
        // (Seres humanos não digitam 13 dígitos em menos de 100ms)
        if (currentTime - lastKeyTime > 100) {
            barcodeAccumulator = "";
        }

        // Ignora teclas de controle, exceto Enter
        if (e.key.length === 1) {
            barcodeAccumulator += e.key;
            lastKeyTime = currentTime;
        }

        // Se pressionar Enter e tivermos algo acumulado
        if (e.key === "Enter" && barcodeAccumulator.length >= 3) {
            const potentialBarcode = barcodeAccumulator.trim();
            console.log("[Scanner USB] Identificado código:", potentialBarcode);
            
            // Se não estivermos focados em nenhum input ou se estivermos na busca
            const activeEl = document.activeElement;
            const isInput = activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA";
            
            if (!isInput || activeEl.id === "busca-produto") {
                e.preventDefault();
                const inputBusca = document.getElementById('busca-produto');
                if (inputBusca) {
                    inputBusca.value = potentialBarcode;
                    filtrarProdutos();
                }
                barcodeAccumulator = "";
            }
        }
    });
}

// Inicializa o leitor USB ao carregar
inicializarLeitorUSB();

// Exponha calcularTotalCarrinho para o HTML também, mas encapsulado para atualizar a UI
window.calcularTotalCarrinho = function() {
    atualizarAcrescimo();
};

/**
 * Busca dados de um orçamento e carrega no carrinho
 * @param {string} id UUID do orçamento
 */
async function carregarOrcamentoNoCarrinho(id) {
    try {
        console.log(`[App] 💸 Carregando orçamento ${id} no carrinho...`);
        orcamentoIdAtual = id; // ✅ Armazena ID globalmente
        
        // Exibe loader
        mostrarCarregando();
        
        const response = await fetchWithAuth(`${CONFIG.URL_API}/vendas/orcamento/detalhes?id=${id}`);
        
        if (!response.ok) {
            throw new Error('Não foi possível carregar os detalhes do orçamento.');
        }
        
        const orcamento = await response.json();
        console.log('[App] 📋 Dados do orçamento recebidos:', orcamento);
        
        // 1. Limpa o carrinho atual da loja
        await limparCarrinho(CONFIG.ID_USUARIO_LOJA);
        
        // 2. Adiciona itens ao carrinho
        if (orcamento.itens && Array.isArray(orcamento.itens)) {
            for (const item of orcamento.itens) {
                // Tenta cruzar com catálogo da loja para garantir flags completas (promoção, etc)
                const prodLoja = (typeof produtos !== 'undefined' && Array.isArray(produtos))
                    ? produtos.find(p => p.id === (item.produto_id || item.id))
                    : null;
                const itemFormatado = prodLoja ? { ...prodLoja, ...item } : item;
                // Adiciona ao carrinho usando a estrutura esperada
                adicionarAoCarrinho(itemFormatado, item.quantidade);
            }
        }
        
        // 3. Define cliente se houver
        if (orcamento.cliente) {
            // Busca cliente completo para garantir consistência
            const resultadoCliente = await buscarClientePorCpf(orcamento.cliente.cpf, CONFIG.ID_USUARIO_LOJA);
            if (resultadoCliente.existe && resultadoCliente.cliente) {
                clienteAtual = resultadoCliente.cliente;
                setClienteAtual(resultadoCliente.cliente);
                
                // Preenche UI se o modal for aberto futuramente
                const inputClienteId = document.getElementById('cliente_id');
                if (inputClienteId) inputClienteId.value = clienteAtual.id;
                
                const nomeInfo = document.getElementById('nome-cliente-info');
                if (nomeInfo) {
                    nomeInfo.textContent = clienteAtual.nome_completo || clienteAtual.nome;
                    document.getElementById('info-cliente')?.classList.remove('hidden');
                }
            }
        }
        
        // 4. Aplica observações
        const inputObs = document.getElementById('input-acrescimo-obs');
        if (inputObs && orcamento.observacoes) {
            inputObs.value = orcamento.observacoes;
        }
        
        // 5. Atualiza UI do carrinho
        renderizarCarrinho();
        atualizarBadgeCarrinho();
        atualizarIndicadoresCarrinho();
        
        // 6. Abre o modal do carrinho automaticamente
        setTimeout(() => {
            window.abrirCarrinho();
        }, 800);
        
        console.log('[App] ✅ Orçamento carregado com sucesso!');
        
    } catch (error) {
        console.error('[App] ❌ Erro ao carregar orçamento:', error);
        alert('Erro ao carregar orçamento: ' + error.message);
    } finally {
        ocultarCarregando();
    }
}

// --- LÓGICA DE VARIAÇÕES (GRADE) ---
window.abrirModalVariacoes = async function(produtoId) {
    const modal = document.getElementById('modal-variacoes');
    const container = document.getElementById('variacoes-lista');
    const titulo = document.getElementById('modal-variacoes-titulo');
    const subtitulo = document.getElementById('modal-variacoes-subtitulo');
    
    // Mostra modal com loading
    modal.classList.remove('hidden');
    container.innerHTML = `
        <div class="text-center py-12">
            <div class="animate-spin rounded-full h-10 w-10 border-b-2 border-brand-600 mx-auto"></div>
            <p class="text-sm text-gray-500 mt-4 font-medium">Buscando opções...</p>
        </div>
    `;

    try {
        const produtoMestre = produtos.find(p => p.id === produtoId);
        if (titulo) titulo.textContent = produtoMestre ? produtoMestre.nome : 'Opções Disponíveis';
        if (subtitulo) subtitulo.textContent = 'Este item possui diferentes tamanhos e cores.';

        // Busca variações reais da API com expand=variacoes
        const response = await fetchWithAuth(`${API_ENDPOINTS.PRODUTO}/${produtoId}?expand=variacoes`);
        if (!response.ok) throw new Error('Erro ao buscar variações');
        
        const data = await response.json();
        // A API success() envelopa em .data
        const produtoFull = data.data || data;
        const variacoes = produtoFull.variacoes || [];

        if (variacoes.length === 0) {
            container.innerHTML = `<div class="p-6 text-center text-gray-500 font-medium">Nenhuma variação disponível no momento.</div>`;
            return;
        }

        // Armazena no mapa de cache global para adição instantânea sem novo fetch
        window._variacoesMap = window._variacoesMap || {};
        const baseUrl = (CONFIG.URL_BASE_WEB || '').replace(/\/$/, '');

        variacoes.forEach(v => {
            let imgPath = null;
            if (v.fotos && v.fotos.length > 0 && v.fotos[0].arquivo_path) {
                imgPath = v.fotos[0].arquivo_path.replace(/^\//, '');
            } else if (produtoMestre && produtoMestre.fotos && produtoMestre.fotos.length > 0 && produtoMestre.fotos[0].arquivo_path) {
                imgPath = produtoMestre.fotos[0].arquivo_path.replace(/^\//, '');
            }

            v.imagem = imgPath 
                ? `${baseUrl}/${imgPath}` 
                : (produtoMestre && produtoMestre.imagem ? produtoMestre.imagem : 'https://dummyimage.com/150x150/f3f4f6/9ca3af.png?text=Sem+Foto');
            v.produto_id = produtoId;
            window._variacoesMap[v.id] = v;
        });

        container.innerHTML = variacoes.map(v => {
            const temEstoque = parseFloat(v.estoque_atual || 0) > 0;
            return `
            <div 
                ${temEstoque ? `onclick="adicionarVariacaoDireto('${v.id}', '${produtoId}')"` : ''} 
                class="flex justify-between items-center p-3 sm:p-4 border rounded-xl transition-all shadow-sm bg-white
                       ${temEstoque ? 'border-gray-100 hover:border-brand-300 hover:bg-brand-50 cursor-pointer active:scale-[0.98]' : 'border-gray-200 opacity-60 cursor-not-allowed'}"
                title="${temEstoque ? 'Adicionar esta opção' : 'Opção sem estoque disponível'}"
            >
                <div class="flex items-center gap-3 min-w-0">
                    <img 
                        src="${v.imagem}" 
                        alt="${v.cor || 'Modelo'}" 
                        class="w-14 h-14 sm:w-16 sm:h-16 object-cover rounded-xl border border-gray-100 shadow-sm shrink-0 bg-gray-50"
                        onerror="this.onerror=null; this.src='https://dummyimage.com/150x150/f3f4f6/9ca3af.png?text=Sem+Foto';"
                        loading="lazy"
                    >
                    <div class="flex flex-col min-w-0">
                        <div class="flex items-center gap-2 flex-wrap">
                            <span class="px-2 py-0.5 bg-gray-100 text-gray-700 text-[11px] font-semibold rounded uppercase tracking-wider">${v.tamanho || 'U'}</span>
                            <span class="font-bold ${temEstoque ? 'text-gray-900' : 'text-gray-400 line-through'} text-sm sm:text-base truncate">${v.cor || 'Única'}</span>
                        </div>
                        <span class="text-[11px] text-gray-400 mt-1 truncate">Ref: ${v.codigo_referencia || 'N/A'}</span>
                    </div>
                </div>
                <div class="flex flex-col items-end shrink-0 pl-2">
                    <span class="text-base sm:text-lg font-bold ${temEstoque ? 'text-red-600' : 'text-gray-400'}">${formatarMoeda(v.preco_venda_sugerido)}</span>
                    <span class="text-[11px] ${temEstoque ? 'text-emerald-600 font-semibold' : 'text-red-500 font-bold'}">
                        ${temEstoque ? `Estoque: ${formatarQuantidade(v.estoque_atual, false)}` : 'Sem estoque'}
                    </span>
                </div>
            </div>`;
        }).join('');

    } catch (error) {
        console.error('[App] Erro ao carregar variações:', error);
        container.innerHTML = `<div class="p-6 text-center text-red-500 font-medium">Falha ao carregar opções. Tente novamente.</div>`;
    }
};

window.adicionarVariacaoDireto = async function(idVariacao, idMestre) {
    try {
        mostrarCarregando();
        
        let variacao = (window._variacoesMap && window._variacoesMap[idVariacao]) ? window._variacoesMap[idVariacao] : null;

        // Se não estiver em memória, busca os dados da API
        if (!variacao) {
            const response = await fetchWithAuth(`${API_ENDPOINTS.PRODUTO}/${idVariacao}`);
            if (!response.ok) throw new Error('Não foi possível carregar dados da variação');
            
            const resJson = await response.json();
            variacao = resJson.data || resJson;
        }
        
        // Adiciona ao carrinho (quantidade 1 por padrão no seletor rápido)
        if (adicionarAoCarrinho(variacao, 1)) {
            fecharModal('modal-variacoes');
            atualizarBadgeCarrinho();
            
            // Feedback visual no card mestre se existir
            const card = document.querySelector(`[data-produto-card="${idMestre}"]`);
            if (card) {
                const badge = card.querySelector('.badge-no-carrinho');
                if (badge) badge.classList.remove('hidden');
            }
        }
    } catch (error) {
        alert('Erro ao adicionar variação: ' + error.message);
    } finally {
        ocultarCarregando();
    }
};

// ==========================================================================
// ✅ AUXILIARES DE DIVISÃO DE PAGAMENTO (MÚLTIPLAS FORMAS)
// ==========================================================================
window.adicionarLinhaPagamentoMultiplo = function() {
    const lista = document.getElementById('lista-pagamentos-multiplos');
    if (!lista) return;
    
    const index = lista.children.length;
    const row = document.createElement('div');
    row.className = 'flex items-center gap-2 bg-white p-2 rounded-md border border-gray-200';
    row.setAttribute('data-index', index);
    
    // Constrói options de formas de pagamento
    let optionsHtml = '<option value="">Selecione o pagamento...</option>';
    const temMpConfigurado = Boolean(window.GATEWAY_CONFIG?.tem_mercado_pago || (window.GATEWAY_CONFIG?.habilitado && window.GATEWAY_CONFIG?.gateway === 'mercadopago'));
    if (window.formasPagamento && window.formasPagamento.length > 0) {
        window.formasPagamento.forEach(forma => {
            const nomeLower = (forma.nome || '').toLowerCase();
            const tipo = forma.tipo || '';
            const isCartao = (tipo === 'CARTAO' || tipo === 'CARTAO_CREDITO' || tipo === 'CARTAO_DEBITO' || nomeLower.includes('cartão') || nomeLower.includes('cartao'));
            const isPix = (tipo === 'PIX' || tipo === 'PIX_ESTATICO' || nomeLower.includes('pix'));

            if (temMpConfigurado && isCartao) return;
            if (temMpConfigurado && tipo === 'PIX_ESTATICO') return;

            let nomeExibicao = forma.nome;
            if (temMpConfigurado && isPix) {
                nomeExibicao = '⚡ PIX Mercado Pago';
            }
            if (temMpConfigurado && (tipo === 'MERCADOPAGO' || nomeLower.includes('mercado'))) {
                nomeExibicao = '💳 Cartão / Mercado Pago';
            }
            optionsHtml += `<option value="${forma.id}">${nomeExibicao}</option>`;
        });
    }
    
    // Calcula o valor restante sugerido para a nova linha
    const totalVenda = parseFloat(calcularTotalCarrinho() || 0);
    const totalInformado = window.obterTotalInformadoMultiplo();
    const restante = Math.max(0, totalVenda - totalInformado);
    
    row.innerHTML = `
        <select class="select-forma-pagamento flex-1 p-2 border border-gray-300 rounded focus:ring-blue-500 focus:border-blue-500 text-sm">
            ${optionsHtml}
        </select>
        <input
            type="number"
            step="0.01"
            min="0.01"
            class="input-valor-pagamento w-32 p-2 border border-gray-300 rounded focus:ring-blue-500 focus:border-blue-500 text-sm font-semibold"
            placeholder="R$ 0,00"
            value="${restante > 0 ? restante.toFixed(2) : ''}"
        />
        <button
            type="button"
            class="btn-remover-pagamento text-red-500 hover:text-red-700 hover:bg-red-50 p-2 rounded transition-colors"
        >
            🗑️
        </button>
    `;
    
    // Add event listeners
    row.querySelector('.select-forma-pagamento').addEventListener('change', window.recalcularResumoMultiplo);
    row.querySelector('.input-valor-pagamento').addEventListener('input', window.recalcularResumoMultiplo);
    row.querySelector('.btn-remover-pagamento').addEventListener('click', function() {
        row.remove();
        window.recalcularResumoMultiplo();
    });
    
    lista.appendChild(row);
    window.recalcularResumoMultiplo();
};

window.obterTotalInformadoMultiplo = function() {
    const inputs = document.querySelectorAll('.input-valor-pagamento');
    let total = 0;
    inputs.forEach(input => {
        total += parseFloat(input.value || 0);
    });
    return total;
};

window.recalcularResumoMultiplo = function() {
    // ✅ Garante que o total exibido reflete o desconto global atual
    atualizarResumoModalFinalizar();
    
    const totalVenda = parseFloat(calcularTotalCarrinho() || 0);
    const totalInformado = window.obterTotalInformadoMultiplo();
    const restante = totalVenda - totalInformado;
    
    const elTotalVenda = document.getElementById('multiplo-total-venda');
    const elTotalInformado = document.getElementById('multiplo-total-informado');
    const elRestanteValor = document.getElementById('valor-multiplo-restante');
    const elRestanteLabel = document.getElementById('label-multiplo-restante');
    const btnConfirmar = document.getElementById('btn-confirmar-pedido');
    
    if (elTotalVenda) elTotalVenda.textContent = formatarMoeda(totalVenda);
    if (elTotalInformado) elTotalInformado.textContent = formatarMoeda(totalInformado);
    
    if (elRestanteValor) {
        elRestanteValor.textContent = formatarMoeda(Math.abs(restante));
        
        // Remove classes de cor anteriores
        elRestanteValor.classList.remove('text-red-600', 'text-green-600', 'text-yellow-600');
        
        if (Math.abs(restante) < 0.01) {
            // Valor bateu exatamente!
            elRestanteValor.textContent = 'Pago!';
            elRestanteValor.classList.add('text-green-600');
            if (elRestanteLabel) elRestanteLabel.textContent = 'Status:';
            if (btnConfirmar) btnConfirmar.disabled = false;
        } else if (restante > 0) {
            // Ainda falta pagar
            elRestanteValor.classList.add('text-red-600');
            if (elRestanteLabel) elRestanteLabel.textContent = 'Restante:';
            if (btnConfirmar) btnConfirmar.disabled = true;
        } else {
            // Pagou a mais
            elRestanteValor.classList.add('text-yellow-600');
            if (elRestanteLabel) elRestanteLabel.textContent = 'Excedente:';
            if (btnConfirmar) btnConfirmar.disabled = true; // Força bater exato
        }
    }
};

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
export { init, carregarProdutos, abrirModal, fecharModal };