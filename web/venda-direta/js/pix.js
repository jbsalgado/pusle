// pix.js - Geração de QR Code PIX Estático (CORRIGIDO)
import { fetchWithAuth } from './api.js';
import { API_ENDPOINTS, CONFIG } from './config.js';
// Baseado na especificação EMV QR Code do Banco Central

// Cache de configuração PIX (carregado da API)
let PIX_CONFIG_CACHE = null;

/**
 * Carrega configuração PIX da API
 * @param {string} usuarioId - ID do usuário
 * @returns {Promise<{chave: string, nome: string, cidade: string}>}
 */
export async function carregarConfigPix(usuarioId) {
    // Se já tem cache, retorna
    if (PIX_CONFIG_CACHE) {
        return PIX_CONFIG_CACHE;
    }

    try {
        // Tenta usar window.CONFIG primeiro, depois importa se necessário
        let urlApi = window.CONFIG?.URL_API;
        if (!urlApi) {
            try {
                const { CONFIG: configModule } = await import('./config.js');
                urlApi = configModule.URL_API;
                // Disponibiliza no window para próximas chamadas
                if (!window.CONFIG) {
                    window.CONFIG = configModule;
                }
            } catch (e) {
                console.warn('[PIX] Erro ao importar CONFIG, usando fallback:', e);
                // Fallback: constrói URL baseada na origem atual
                const pathname = window.location.pathname;
                const basePath = pathname.replace(/\/venda-direta.*$/, '');
                urlApi = window.location.origin + basePath + '/index.php';
            }
        }
        
        const url = `${urlApi}/api/usuario/dados-loja?usuario_id=${usuarioId}`;
        
        const response = await fetchWithAuth(url, { });
        
        if (!response.ok) {
            throw new Error(`Erro ao carregar dados PIX: ${response.status}`);
        }

        const dados = await response.json();
        
        if (dados.erro) {
            throw new Error(dados.erro);
        }

        // Valida se tem dados PIX
        if (!dados.pix_chave || !dados.pix_nome || !dados.pix_cidade) {
            throw new Error('Configuração PIX não encontrada. Configure os dados PIX nas configurações da loja.');
        }

        // Armazena no cache
        PIX_CONFIG_CACHE = {
            chave: dados.pix_chave,
            nome: dados.pix_nome,
            cidade: dados.pix_cidade
        };

        return PIX_CONFIG_CACHE;
    } catch (error) {
        console.error('[PIX] Erro ao carregar configuração PIX:', error);
        throw error;
    }
}

/**
 * Limpa o cache de configuração PIX (útil após atualizações)
 */
export function limparCachePix() {
    PIX_CONFIG_CACHE = null;
}

/**
 * Gera o código PIX estático (EMV QR Code)
 * @param {string} chave - Chave PIX
 * @param {string} nome - Nome do recebedor
 * @param {string} cidade - Cidade do recebedor
 * @param {number} valor - Valor da transação (opcional)
 * @param {string} descricao - Identificador da transação (TxID)
 * @returns {string} Código PIX EMV
 */
/**
 * Detecta o tipo de chave PIX e formata adequadamente
 * @param {string} chave - Chave PIX original
 * @returns {string} Chave formatada corretamente
 */
function detectarETratarChavePix(chave) {
    if (!chave) return '';
    
    // Remove espaços e caracteres especiais para análise
    const chaveLimpa = chave.trim();
    
    // 1. EMAIL: Contém @
    if (chaveLimpa.includes('@')) {
        // Valida formato básico de email
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (emailRegex.test(chaveLimpa)) {
            console.log('[PIX] Chave de EMAIL detectada:', chaveLimpa);
            return chaveLimpa;
        }
    }
    
    // 2. Extrai apenas números para análise
    const apenasNumeros = chaveLimpa.replace(/[^0-9]/g, '');
    
    // 3. CNPJ: 14 dígitos numéricos
    if (apenasNumeros.length === 14) {
        console.log('[PIX] Chave de CNPJ detectada:', apenasNumeros);
        return apenasNumeros; // CNPJ sem formatação
    }
    
    // 4. TELEFONE: 10 ou 11 dígitos (verifica ANTES de CPF para evitar falsos positivos)
    // Telefone brasileiro: (XX) XXXXX-XXXX ou (XX) XXXXXXXXX
    // DDD: 2 dígitos, número: 8 ou 9 dígitos
    if (apenasNumeros.length === 10 || apenasNumeros.length === 11) {
        const ddd = apenasNumeros.substring(0, 2);
        const numero = apenasNumeros.substring(2);
        
        // Valida DDD (11-99, exceto alguns inválidos)
        const dddValido = /^[1-9][1-9]$/.test(ddd);
        
        if (apenasNumeros.length === 10) {
            // Telefone fixo: 10 dígitos (DDD + 8 dígitos)
            // Número fixo: não pode começar com 0 ou 1
            const numeroValido = /^[2-9][0-9]{7}$/.test(numero);
            if (dddValido && numeroValido) {
                const chaveFormatada = '+55' + apenasNumeros;
                console.log('[PIX] Chave de TELEFONE FIXO detectada (10 dígitos), formatando para E.164:', apenasNumeros, '→', chaveFormatada);
                return chaveFormatada;
            }
        } else if (apenasNumeros.length === 11) {
            // Pode ser telefone celular (11 dígitos) ou CPF
            // Celular: DDD (2) + 9 (obrigatório) + 8 dígitos
            // CPF: 11 dígitos, pode começar com qualquer número
            const numeroValido = /^9[0-9]{8}$/.test(numero); // Celular sempre começa com 9
            
            if (dddValido && numeroValido) {
                // É celular (começa com 9 após o DDD)
                const chaveFormatada = '+55' + apenasNumeros;
                console.log('[PIX] Chave de TELEFONE CELULAR detectada (11 dígitos), formatando para E.164:', apenasNumeros, '→', chaveFormatada);
                return chaveFormatada;
            } else {
                // Não é celular válido, provavelmente é CPF
                console.log('[PIX] Chave de CPF detectada (11 dígitos, não é celular válido):', apenasNumeros);
                return apenasNumeros;
            }
        }
    }
    
    // 5. CPF: 11 dígitos numéricos (se não foi identificado como telefone)
    if (apenasNumeros.length === 11) {
        // Valida se é CPF válido (não pode ser todos os dígitos iguais)
        const todosIguais = /^(\d)\1{10}$/.test(apenasNumeros);
        if (!todosIguais) {
            console.log('[PIX] Chave de CPF detectada:', apenasNumeros);
            return apenasNumeros; // CPF sem formatação
        }
    }
    
    // 6. TELEFONE já formatado com +55
    if (chaveLimpa.startsWith('+55')) {
        const numeros = chaveLimpa.replace(/[^0-9]/g, '');
        if (numeros.length >= 12 && numeros.length <= 13) { // +55 + 10 ou 11 dígitos
            console.log('[PIX] Chave de TELEFONE já formatada (E.164):', chaveLimpa);
            return chaveLimpa;
        }
    }
    
    // 7. CHAVE ALEATÓRIA (UUID ou outra string alfanumérica)
    // Remove apenas caracteres inválidos, mantém alfanuméricos e alguns especiais
    const chaveAleatoria = chaveLimpa.replace(/[^0-9a-zA-Z@.+.-]/g, '');
    if (chaveAleatoria.length > 0) {
        console.log('[PIX] Chave ALEATÓRIA detectada:', chaveAleatoria);
        return chaveAleatoria;
    }
    
    // Fallback: retorna a chave original limpa
    console.warn('[PIX] Tipo de chave não identificado, usando original:', chaveLimpa);
    return chaveLimpa.replace(/[^0-9a-zA-Z@.+.-]/g, '');
}

export function gerarCodigoPixEstatico(chave, nome, cidade, valor = null, descricao = null) {
    // ✅ CORREÇÃO: Detecta inteligentemente o tipo de chave PIX
    const chaveLimpa = detectarETratarChavePix(chave);
    
    // Início do Payload (Array para montagem)
    const payload = [];
    
    // 1. Point of Initiation Method (Obrigatório, ID 00)
    // 01 = único uso, 12 = múltiplo uso (estático)
    // Para PIX estático, usamos 01 (único uso)
    payload.push('00' + '02' + '01');
    
    // NOTA: Campo 01 (Payload Format Indicator) foi REMOVIDO conforme recomendação
    // da Gemini para PIX estático - garante máxima compatibilidade com bancos

    // 2. Merchant Account Information (Obrigatório, ID 26)
    const gui = '0014br.gov.bcb.pix';
    const chavePix = '01' + String(chaveLimpa.length).padStart(2, '0') + chaveLimpa;
    const merchantAccount = gui + chavePix;
    payload.push('26' + String(merchantAccount.length).padStart(2, '0') + merchantAccount);
    
    // 3. Merchant Category Code (Obrigatório, ID 52)
    // 0000 = Geral/Não definido
    payload.push('52040000');
    
    // 4. Transaction Currency (Obrigatório, ID 53)
    // 986 = BRL (Real Brasileiro)
    payload.push('5303986');
    
    // 5. Transaction Amount (Opcional, ID 54)
    if (valor !== null && parseFloat(valor) > 0) {
        const valorStr = parseFloat(valor).toFixed(2);
        payload.push('54' + String(valorStr.length).padStart(2, '0') + valorStr);
    }
    
    // 6. Country Code (Obrigatório, ID 58)
    payload.push('5802BR');
    
    // 7. Merchant Name (Obrigatório, ID 59)
    // Remove acentos e limita tamanho (Max 25)
    const nomeTratado = removerAcentos(nome).substring(0, 25).toUpperCase().trim();
    payload.push('59' + String(nomeTratado.length).padStart(2, '0') + nomeTratado);
    
    // 8. Merchant City (Obrigatório, ID 60)
    // Remove acentos e limita tamanho (Max 15)
    const cidadeTratada = removerAcentos(cidade).substring(0, 15).toUpperCase().trim();
    payload.push('60' + String(cidadeTratada.length).padStart(2, '0') + cidadeTratada);
    
    // 9. Additional Data Field Template (Opcional, ID 62) - TxID
    // ID 05 dentro do 62 é o Reference Label (TxID)
    let txIdValue = '***'; // Valor padrão exigido se não houver TxID
    
    if (descricao) {
        // Limpa TxID: Apenas letras e números, sem espaços, máx 25 chars
        // O Banco Central exige: [a-zA-Z0-9]
        txIdValue = descricao.replace(/[^a-zA-Z0-9]/g, '').substring(0, 25);
    }
    
    // Se ficou vazio após limpar, usa ***
    if (txIdValue.length === 0) txIdValue = '***';
    
    const txIdField = '05' + String(txIdValue.length).padStart(2, '0') + txIdValue;
    payload.push('62' + String(txIdField.length).padStart(2, '0') + txIdField);
    
    // 10. CRC16 (Obrigatório, ID 63)
    const payloadSemCRC = payload.join('');
    const dadosParaCRC = payloadSemCRC + '6304'; // Adiciona ID e tamanho do CRC
    const crc = calcularCRC16(dadosParaCRC);
    
    const codigoFinal = dadosParaCRC + crc;
    
    console.log('[PIX] ✅ Código PIX gerado:', {
        chaveOriginal: chave,
        chaveLimpa: chaveLimpa,
        nome: nomeTratado,
        cidade: cidadeTratada,
        valor: valor,
        txId: txIdValue,
        inicioCodigo: codigoFinal.substring(0, 6),
        crc: crc,
        tamanhoTotal: codigoFinal.length
    });
    
    return codigoFinal;
}

/**
 * Remove acentos para garantir compatibilidade bancária
 */
function removerAcentos(str) {
    return str.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

/**
 * Calcula CRC16-CCITT (0x1021) conforme especificação ISO/IEC 13239
 */
function calcularCRC16(data) {
    let crc = 0xFFFF;
    const polynomial = 0x1021;
    
    for (let i = 0; i < data.length; i++) {
        crc ^= (data.charCodeAt(i) << 8);
        for (let bit = 0; bit < 8; bit++) {
            if ((crc & 0x8000)) {
                crc = ((crc << 1) ^ polynomial) & 0xFFFF;
            } else {
                crc = (crc << 1) & 0xFFFF;
            }
        }
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
}

// --- Funções Visuais (Modal) ---

/**
 * Gera QR Code visualmente no container
 * Usa múltiplas APIs como fallback para garantir funcionamento
 */
export async function gerarQRCodeVisual(codigoPix, container) {
    try {
        container.innerHTML = '<div class="text-center p-4 text-gray-600">Gerando QR Code...</div>';
        
        // Lista de APIs QR Code como fallback (ordem de preferência)
        const qrCodeApis = [
            `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(codigoPix)}`,
            `https://chart.googleapis.com/chart?chs=300x300&cht=qr&chl=${encodeURIComponent(codigoPix)}`,
            `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(codigoPix)}`
        ];
        
        let currentApiIndex = 0;
        
        const img = document.createElement('img');
        img.alt = 'QR Code PIX';
        img.className = 'mx-auto border rounded-lg shadow-sm';
        img.style.maxWidth = '250px';
        img.style.width = '100%';
        img.style.height = 'auto';
        img.style.display = 'block';
        
        // Função para tentar próxima API em caso de erro
        const tryNextApi = () => {
            currentApiIndex++;
            if (currentApiIndex < qrCodeApis.length) {
                console.log(`[PIX] Tentando API ${currentApiIndex + 1}/${qrCodeApis.length}...`);
                img.src = qrCodeApis[currentApiIndex];
            } else {
                console.error('[PIX] Todas as APIs falharam');
                container.innerHTML = `
                    <div class="bg-yellow-50 border border-yellow-200 rounded-lg p-4 text-center">
                        <p class="text-yellow-800 text-sm font-semibold mb-2">⚠️ QR Code não disponível</p>
                        <p class="text-yellow-700 text-xs">Use o código copia e cola abaixo para pagar</p>
                    </div>
                `;
            }
        };
        
        img.onload = () => { 
            console.log('[PIX] ✅ QR Code carregado com sucesso');
            container.innerHTML = ''; 
            container.appendChild(img); 
        };
        
        img.onerror = () => {
            console.warn(`[PIX] ⚠️ API ${currentApiIndex + 1} falhou, tentando próxima...`);
            tryNextApi();
        };
        
        // Inicia com a primeira API
        img.src = qrCodeApis[0];
        
    } catch (error) {
        console.error('[PIX] Erro ao gerar QR Code:', error);
        container.innerHTML = `
            <div class="bg-red-50 border border-red-200 rounded-lg p-4 text-center">
                <p class="text-red-800 text-sm font-semibold mb-2">❌ Erro ao gerar QR Code</p>
                <p class="text-red-700 text-xs">Use o código copia e cola abaixo para pagar</p>
            </div>
        `;
    }
}

// Variável foi substituída por window.dadosPedidoPix para garantir persistência contra closures


/**
 * Abre o Modal com os dados preenchidos
 * @param {number} valor - Valor da transação
 * @param {string} txId - ID da transação
 * @param {object} dadosPedido - Dados do pedido (opcional)
 * @param {string} usuarioId - ID do usuário (opcional, tenta buscar de window.CONFIG)
 */
export async function mostrarModalPixEstatico(valor, txId, dadosPedido = null, usuarioId = null) {
    console.log('[PIX] Abrindo modal para:', valor, txId);
    
    window.dadosPedidoPix = dadosPedido || null;
    
    const modal = document.getElementById('modal-pix-estatico');
    if (!modal) {
        alert('Erro: Modal PIX não encontrado no HTML.');
        return;
    }

    // Mostra modal com loading
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.body.style.overflow = 'hidden';

    // Mostra indicador de carregamento
    const elContainerQR = document.getElementById('pix-qrcode-container');
    const elCodigo = document.getElementById('pix-codigo-copia-cola');
    if (elContainerQR) {
        elContainerQR.innerHTML = '<div class="text-center p-4"><p class="text-gray-600">Carregando configuração PIX...</p></div>';
    }
    if (elCodigo) {
        elCodigo.textContent = 'Carregando...';
    }

    try {
        // Busca usuarioId se não foi fornecido
        if (!usuarioId) {
            usuarioId = window.CONFIG?.ID_USUARIO_LOJA || null;
        }

        if (!usuarioId) {
            // Tenta buscar do CONFIG importado
            try {
                const { CONFIG } = await import('./config.js');
                usuarioId = CONFIG.ID_USUARIO_LOJA;
            } catch (e) {
                console.error('[PIX] Erro ao importar CONFIG:', e);
            }
        }
        
        if (!usuarioId) {
            throw new Error('ID do usuário não encontrado. Não é possível gerar QR Code PIX.');
        }

        // Carrega configuração PIX da API
        const pixConfig = await carregarConfigPix(usuarioId);

        // 1. Gera o código PIX string
        const codigoPix = gerarCodigoPixEstatico(
            pixConfig.chave,
            pixConfig.nome,
            pixConfig.cidade,
            valor,
            txId
        );

        // 2. Preenche os dados na tela
        const elValor = document.getElementById('pix-valor');
        
        if (elValor) elValor.textContent = `R$ ${parseFloat(valor).toFixed(2).replace('.', ',')}`;
        if (elCodigo) elCodigo.textContent = codigoPix;
        if (elContainerQR) gerarQRCodeVisual(codigoPix, elContainerQR);

    } catch (error) {
        console.error('[PIX] Erro ao carregar configuração PIX:', error);
        
        // Mostra mensagem de erro
        if (elContainerQR) {
            elContainerQR.innerHTML = `
                <div class="bg-red-50 border border-red-200 rounded-lg p-4 text-center">
                    <p class="text-red-800 text-sm font-semibold mb-2">❌ Erro ao carregar PIX</p>
                    <p class="text-red-700 text-xs">${error.message}</p>
                    <p class="text-red-600 text-xs mt-2">Configure os dados PIX nas configurações da loja.</p>
                </div>
            `;
        }
        if (elCodigo) {
            elCodigo.textContent = 'Erro: Configure os dados PIX nas configurações da loja.';
        }
    }
}

// --- Funções Globais (Window) para os botões do HTML ---

window.copiarCodigoPix = function() {
    const elCodigo = document.getElementById('pix-codigo-copia-cola');
    if (!elCodigo) {
        console.error('[PIX] Elemento pix-codigo-copia-cola não encontrado');
        return;
    }
    
    const codigo = elCodigo.textContent.trim();
    
    if (!codigo) {
        alert('Código PIX não encontrado. Por favor, recarregue a página.');
        return;
    }
    
    // Tenta usar Clipboard API moderna (similar ao catalogo)
    if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(codigo)
            .then(() => {
                console.log('[PIX] ✅ Código copiado com sucesso');
                mostrarNotificacao('Código PIX copiado!');
            })
            .catch(err => {
                console.error('[PIX] Erro ao copiar:', err);
                copiarCodigoPixFallback(codigo);
            });
    } else {
        // Fallback para navegadores antigos
        copiarCodigoPixFallback(codigo);
    }
};

/**
 * Fallback para copiar código PIX (navegadores antigos)
 */
function copiarCodigoPixFallback(codigo) {
    const textarea = document.createElement('textarea');
    textarea.value = codigo;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, 99999); // Para mobile
    
    try {
        const sucesso = document.execCommand('copy');
        document.body.removeChild(textarea);
        
        if (sucesso) {
            mostrarNotificacao('Código PIX copiado!');
        } else {
            alert('Não foi possível copiar automaticamente. Por favor, selecione e copie manualmente.');
        }
    } catch (err) {
        document.body.removeChild(textarea);
        console.error('[PIX] Erro ao copiar (fallback):', err);
        alert('Por favor, copie o código manualmente.');
    }
}

/**
 * Mostra notificação temporária (similar ao catalogo)
 */
function mostrarNotificacao(mensagem) {
    // Remove notificação anterior se existir
    const notifAnterior = document.getElementById('pix-notificacao');
    if (notifAnterior) {
        notifAnterior.remove();
    }
    
    const notif = document.createElement('div');
    notif.id = 'pix-notificacao';
    notif.className = 'fixed top-4 right-4 bg-green-500 text-white px-6 py-3 rounded-lg shadow-lg z-50';
    notif.style.transition = 'opacity 0.3s ease-in-out';
    notif.textContent = mensagem;
    
    document.body.appendChild(notif);
    
    // Animação de entrada
    setTimeout(() => {
        notif.style.opacity = '1';
    }, 10);
    
    // Remove após 2 segundos
    setTimeout(() => {
        notif.style.opacity = '0';
        setTimeout(() => {
            if (notif.parentNode) {
                notif.remove();
            }
        }, 300);
    }, 2000);
}

window.fecharModalPixEstatico = function() {
    const modal = document.getElementById('modal-pix-estatico');
    if (modal) {
        modal.classList.add('hidden');
        modal.classList.remove('flex');
        document.body.style.overflow = ''; // Restaura rolagem
    }
};

/**
 * Confirma recebimento do PIX e gera comprovante
 */
window.confirmarRecebimentoPix = async function() {
    if (!window.dadosPedidoPix) {
        alert('Erro: Dados do pedido não encontrados. Por favor, recarregue a página.');
        return;
    }
    
    const vendaId = window.dadosPedidoPix.venda_id;
    
    if (!vendaId) {
        alert('Erro: ID da venda não encontrado. A venda pode não ter sido criada corretamente.');
        return;
    }
    
    // Se for pagamento múltiplo, pula a chamada de quitação redundante
    if (window.dadosPedidoPix.pagamentos_multiplos) {
        console.log('[PIX] ✅ Recebimento confirmado via Múltiplos Pagamentos.');
        
        const { getCarrinho, limparCarrinho } = await import('./cart.js');
        let carrinho = [];
        try {
            const carrinhoSalvo = localStorage.getItem('carrinho_venda_direta');
            if (carrinhoSalvo) {
                carrinho = JSON.parse(carrinhoSalvo);
            }
        } catch (e) {
            console.warn('[PIX] Não foi possível recuperar carrinho do localStorage');
        }
        
        if (carrinho.length === 0 && window.dadosPedidoPix.itens) {
            carrinho = window.dadosPedidoPix.itens;
        }
        
        sessionStorage.setItem('venda_confirmada_comprovante', JSON.stringify({
            venda: window.dadosPedidoPix.venda_dados_completos || window.dadosPedidoPix,
            dadosPedido: window.dadosPedidoPix,
            carrinho: carrinho,
            formaPagamento: 'Múltiplas Formas'
        }));
        
        await limparCarrinho();
        if (typeof fecharModal === 'function') {
            fecharModal('modal-pix-estatico');
        }
        window.location.reload();
        return;
    }
    
    console.log('[PIX] 🔄 Confirmando recebimento da venda:', vendaId);
    
    try {
        console.log('[Pix] Confirmando recebimento no backend...');
        const response = await fetchWithAuth(API_ENDPOINTS.PEDIDO_CONFIRMAR_RECEBIMENTO, {
            method: 'POST',
            body: JSON.stringify({ 
                venda_id: vendaId,
                emitir_fiscal: window.dadosPedidoPix.emitir_fiscal || false // ✅ NOVO: Repassa flag para emissão fiscal
            })
        });

        if (!response.ok) {
            const errorText = await response.text();
            throw new Error(`Erro ao confirmar recebimento: ${response.status} - ${errorText}`);
        }

        const responseJson = await response.json();
        const vendaConfirmada = responseJson.dados || responseJson.data || responseJson;
        console.log('[PIX] ✅ Recebimento confirmado com sucesso!', vendaConfirmada);
        
    // Importa funções necessárias dinamicamente
    const { getCarrinho, limparCarrinho } = await import('./cart.js');
    
    // Busca dados do carrinho (se ainda estiverem disponíveis)
    let carrinho = [];
    try {
        // Tenta buscar do localStorage ou da memória
        const carrinhoSalvo = localStorage.getItem('carrinho_venda_direta');
        if (carrinhoSalvo) {
            carrinho = JSON.parse(carrinhoSalvo);
        }
    } catch (e) {
        console.warn('[PIX] Não foi possível recuperar carrinho do localStorage');
    }
    
    // Se não tiver carrinho, usa dados do pedido
    if (carrinho.length === 0 && window.dadosPedidoPix.itens) {
        carrinho = window.dadosPedidoPix.itens;
    }
    
    if (carrinho.length === 0) {
        alert('Erro: Não foi possível recuperar os itens da venda.');
        return;
    }
    
        // Busca parcelas se houver (usa dados da venda confirmada)
        let parcelas = vendaConfirmada.parcelas || null;
        if (!parcelas && window.dadosPedidoPix.numero_parcelas > 1) {
        try {
                const response = await fetchWithAuth(`${API_ENDPOINTS.PEDIDO_PARCELAS}?venda_id=${vendaId}`, {});
            if (response.ok) {
                const dadosParcelas = await response.json();
                parcelas = dadosParcelas.parcelas || null;
            }
        } catch (error) {
            console.warn('[PIX] Erro ao buscar parcelas:', error);
        }
    }
    
    // Busca dados do cliente se houver (para vendas parceladas)
    let dadosCliente = null;
    if (window.dadosPedidoPix.cliente_id) {
        try {
            const response = await fetchWithAuth(`${API_ENDPOINTS.CLIENTE}/${window.dadosPedidoPix.cliente_id}`, { });
            if (response.ok) {
                const cliente = await response.json();
                dadosCliente = {
                    nome: cliente.nome_completo || cliente.nome || '',
                    cpf: cliente.cpf || '',
                    telefone: cliente.telefone || '',
                    endereco: cliente.endereco_logradouro || cliente.logradouro || '',
                    numero: cliente.endereco_numero || cliente.numero || '',
                    complemento: cliente.endereco_complemento || cliente.complemento || '',
                    bairro: cliente.endereco_bairro || cliente.bairro || '',
                    cidade: cliente.endereco_cidade || cliente.cidade || '',
                    estado: cliente.endereco_estado || cliente.estado || '',
                    cep: cliente.endereco_cep || cliente.cep || ''
                };
            }
        } catch (error) {
            console.warn('[PIX] Erro ao buscar dados do cliente:', error);
        }
    }
    
        // Salva dados para exibir comprovante após reload (desembrulhando .data se existir)
        const { formatarMoeda } = await import('./utils.js');
        sessionStorage.setItem('venda_confirmada_comprovante', JSON.stringify({
            venda: vendaConfirmada?.data || vendaConfirmada,
            dadosPedido: window.dadosPedidoPix,
            carrinho: carrinho,
            formaPagamento: 'PIX'
        }));
        
        // Limpa carrinho
        await limparCarrinho();
    
    // Fecha o modal
    fecharModalPixEstatico();
    
    // Limpa dados
    window.dadosPedidoPix = null;
        
        // ✅ Reload da página PRIMEIRO, comprovante será exibido após reload
        console.log('[PIX] 🔄 Recarregando página para atualizar estoques...');
        window.location.reload();
    } catch (error) {
        console.error('[PIX] ❌ Erro ao confirmar recebimento:', error);
        alert('Erro ao confirmar recebimento: ' + error.message);
    }
};

/**
 * Gera comprovante de venda para impressora térmica
 */
async function gerarComprovanteVenda(carrinho, dadosPedido) {
    window.comprovanteImagem = null; // Limpa cache anterior para forçar recriação sob demanda se solicitado
    console.log('[PIX] 🧾 Gerando comprovante. Parcelas:', dadosPedido.parcelas?.length || 0);
    console.log('[PIX] 📊 Dados do pedido:', {
        numero_parcelas: dadosPedido.numero_parcelas,
        tem_parcelas: !!dadosPedido.parcelas,
        quantidade_parcelas: dadosPedido.parcelas?.length || 0,
        parcelas: dadosPedido.parcelas
    });
    
    const now = new Date();
    const dataHora = formatarDataHora(now);
    
    // Busca dados da loja da API
    let dadosEmpresa = {
        nome: 'Loja',
        cpf_cnpj: '',
        telefone: '',
        email: '',
        endereco_completo: '',
        nome_loja: 'Loja'
    };
    
    try {
        const response = await fetchWithAuth(`${API_ENDPOINTS.USUARIO_DADOS_LOJA}?usuario_id=${CONFIG.ID_USUARIO_LOJA}`);
        if (response.ok) {
            const dadosLoja = await response.json();
            dadosEmpresa = {
                nome: dadosLoja.nome_loja || dadosLoja.nome || 'Loja',
                cpf_cnpj: dadosLoja.cpf_cnpj || '',
                telefone: dadosLoja.telefone || '',
                email: dadosLoja.email || '',
                endereco: dadosLoja.endereco || '',
                bairro: dadosLoja.bairro || '',
                cidade: dadosLoja.cidade || '',
                estado: dadosLoja.estado || '',
                endereco_completo: dadosLoja.endereco_completo || '',
                logo_path: dadosLoja.logo_path || '',
                nome_loja: dadosLoja.nome_loja || dadosLoja.nome || 'Loja'
            };
        }
    } catch (error) {
        console.warn('[PIX] Erro ao buscar dados da loja, usando valores padrão:', error);
    }
    
    // Constrói URL da logo se houver
    let logoUrl = '';
    if (dadosEmpresa.logo_path) {
        let logoPath = dadosEmpresa.logo_path.trim();
        
        // Se não for URL completa (http:// ou https://), precisa construir a URL completa
        if (!logoPath.match(/^https?:\/\//)) {
            // Remove barra inicial se houver
            logoPath = logoPath.replace(/^\//, '');
            
            // Tenta usar CONFIG (pode estar disponível globalmente ou precisa importar)
            let baseUrl = '';
            if (window.CONFIG && window.CONFIG.URL_BASE_WEB) {
                baseUrl = window.CONFIG.URL_BASE_WEB.replace(/\/$/, '');
            } else {
                try {
                    const { CONFIG } = await import('./config.js');
                    if (CONFIG && CONFIG.URL_BASE_WEB) {
                        baseUrl = CONFIG.URL_BASE_WEB.replace(/\/$/, '');
                    }
                } catch (e) {
                    console.warn('[PIX] Não foi possível importar CONFIG, usando fallback');
                }
            }
            
            // Se ainda não tem baseUrl, usa window.location como fallback
            if (!baseUrl) {
                const pathParts = window.location.pathname.split('/').filter(p => p);
                // Remove 'venda-direta' ou 'index.html' do final
                pathParts.pop();
                baseUrl = window.location.origin + (pathParts.length > 0 ? '/' + pathParts.join('/') : '');
            }
            
            logoUrl = baseUrl + '/' + logoPath;
        } else {
            // URL completa - usa como está
            logoUrl = logoPath;
        }
    }
    
    // Helper para converter valores (trata virgula/ponto)
    const parseMoney = (val) => {
        if (!val) return 0;
        if (typeof val === 'number') return val;
        // Remove R$ e espaços, troca vírgula por ponto
        let str = val.toString().replace('R$', '').trim();
        // Se tiver ponto como separador de milhar e vírgula como decimal (formato BR: 1.000,00)
        if (str.includes('.') && str.includes(',')) {
             str = str.replace(/\./g, '').replace(',', '.');
        } else {
             // Se tiver apenas vírgula
             str = str.replace(',', '.');
        }
        return parseFloat(str) || 0;
    };

    // Formata CPF/CNPJ
    const cpfCnpjLimpo = dadosEmpresa.cpf_cnpj ? dadosEmpresa.cpf_cnpj.replace(/[^\d]/g, '') : '';
    const cpfCnpjFormatado = formatarCpfCnpj(dadosEmpresa.cpf_cnpj);
    const isCNPJ = cpfCnpjLimpo.length === 14;
    
    // Formata telefone
    const telefoneFormatado = formatarTelefone(dadosEmpresa.telefone);
    
    // Monta endereço completo a partir dos campos individuais ou usa endereco_completo
    let endereco = '';
    let cidade = '';
    
    if (dadosEmpresa.endereco || dadosEmpresa.bairro || dadosEmpresa.cidade || dadosEmpresa.estado) {
        // Usa campos individuais
        endereco = dadosEmpresa.endereco || '';
        const partesCidade = [];
        if (dadosEmpresa.bairro) partesCidade.push(dadosEmpresa.bairro);
        if (dadosEmpresa.cidade) partesCidade.push(dadosEmpresa.cidade);
        if (dadosEmpresa.estado) partesCidade.push(dadosEmpresa.estado);
        cidade = partesCidade.join(', ');
    } else if (dadosEmpresa.endereco_completo) {
        // Fallback: usa endereco_completo e separa
        const enderecoPartes = dadosEmpresa.endereco_completo.split(',');
        endereco = enderecoPartes[0] || '';
        cidade = enderecoPartes.slice(1).join(', ').trim() || '';
    }
    
    // ✅ CORREÇÃO: Priorizar valor total da venda salva no banco (já inclui todos os descontos e acréscimos)
    // Primeiro tenta buscar do objeto venda dentro de dadosPedido (se existir), senão busca direto em dadosPedido
    const dadosVenda = dadosPedido.venda || dadosPedido;
    
    // Garante array de itens do carrinho mesmo se vier dentro de dadosPedido
    const itensComprovante = (Array.isArray(carrinho) && carrinho.length > 0)
        ? carrinho
        : (dadosPedido.itens || dadosPedido.carrinho || []);
    
    // Tenta usar o valor total da venda salva no banco (mais confiável)
    let valorTotal = parseFloat(dadosVenda.valor_total || dadosPedido.valorTotal || dadosPedido.valor_total || 0);
    
    // Calcula totais detalhados para exibição (Subtotal e Descontos)
    let subtotalGeral = 0;
    let totalDescontos = 0;
    
    itensComprovante.forEach(item => {
        // Normalização de campos
        const preco = parseFloat(item.preco_final || item.preco || item.preco_venda_sugerido || item.preco_unitario || item.preco_unitario_venda || 0);
        const qtd = parseFloat(item.quantidade || 0);
        const subtotalItem = preco * qtd;
        
        subtotalGeral += subtotalItem;

        // Processa desconto
        let descontoValor = parseFloat(item.descontoValor || item.desconto_valor || 0);
        let descontoPercentual = parseFloat(item.descontoPercentual || item.desconto_percentual || 0);
        
        let valorDescontoItem = 0;
        if (descontoValor > 0) {
            valorDescontoItem = descontoValor;
        } else if (descontoPercentual > 0) {
            valorDescontoItem = subtotalItem * (descontoPercentual / 100);
        }
        totalDescontos += valorDescontoItem;
    });

    // Busca dados do acréscimo para exibição (mesmo que já esteja no valor total)
    // Verifica múltiplas chaves possíveis
    const acrescimoValor = parseMoney(
        dadosVenda.acrescimo_valor || 
        dadosPedido.acrescimo_valor || 
        dadosVenda.acrescimo || 
        dadosPedido.acrescimo || 
        dadosVenda.valor_acrescimo || 
        0
    );
    const acrescimoTipo = dadosVenda.acrescimo_tipo || dadosPedido.acrescimo_tipo || '';
    const acrescimoObs = dadosVenda.observacao_acrescimo || dadosPedido.observacao_acrescimo || '';

    // Busca dados do desconto global na venda (totalmente independente dos itens)
    const descontoGlobalValor = parseMoney(
        dadosVenda.desconto_global_valor ||
        dadosPedido.desconto_global_valor ||
        dadosVenda.desconto_valor ||
        dadosPedido.desconto_valor ||
        0
    );
    const descontoGlobalTipo = dadosVenda.desconto_global_tipo || dadosPedido.desconto_global_tipo || dadosVenda.desconto_tipo || dadosPedido.desconto_tipo || '';
    const descontoGlobalObs = dadosVenda.observacao_desconto_global || dadosPedido.observacao_desconto_global || dadosVenda.observacao_desconto || dadosPedido.observacao_desconto || '';

    // Subtotal líquido dos itens (após eventuais descontos por item)
    const subtotalItensLiquido = Math.max(0, subtotalGeral - totalDescontos);
    
    // Se não houver valor total da venda, calcula com subtotal, desconto global e acréscimo
    if (!valorTotal || valorTotal <= 0) {
        valorTotal = Math.max(0, subtotalItensLiquido - descontoGlobalValor) + acrescimoValor;
    }

    // Recalcula valor total se parecer inconsistente
    const totalCalculado = Math.max(0, subtotalItensLiquido - descontoGlobalValor) + acrescimoValor;
    
    // Se a diferença for maior que 1 centavo, usa o calculado para garantir consistência visual
    if (Math.abs(valorTotal - totalCalculado) > 0.01) {
        console.warn(`[PIX] ⚠️ Divergência no total: Banco=${valorTotal}, Calculado=${totalCalculado}. Usando calculado para consistência visual.`);
        valorTotal = totalCalculado;
    }
    
    // Formata valor
    const valorFormatado = formatarMoeda(valorTotal);
    
    // Função auxiliar para formatar valores no template
    const formatarValor = (val) => {
        return `R$ ${parseFloat(val).toFixed(2).replace('.', ',')}`;
    };
    
    // Gera QR Code PIX para o rodape do comprovante (usa cache — sem nova requisicao)
    // Segue padrao Banco Central (EMV) para cupom nao fiscal de balcao
    let pixQrCode = null;
    try {
        if (PIX_CONFIG_CACHE && PIX_CONFIG_CACHE.chave) {
            pixQrCode = gerarCodigoPixEstatico(
                PIX_CONFIG_CACHE.chave,
                PIX_CONFIG_CACHE.nome,
                PIX_CONFIG_CACHE.cidade,
                valorTotal,
                null
            );
        }
    } catch (e) {
        console.warn('[PIX] Nao foi possivel gerar QR Code para o comprovante:', e.message);
    }

    // Cria HTML do comprovante
    const html = `
<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <title>Comprovante de Venda</title>
    <style>
        *, *::before, *::after {
            box-sizing: border-box;
        }
        @media print {
            @page {
                size: 80mm auto;
                margin: 0;
            }
            html, body {
                width: 72mm !important;
                max-width: 72mm !important;
                margin: 0 !important;
                padding: 2mm 1.5mm !important;
                background: #ffffff !important;
                color: #000000 !important;
                -webkit-print-color-adjust: exact !important;
                print-color-adjust: exact !important;
            }
        }
        body {
            font-family: Arial, 'Helvetica Neue', Helvetica, sans-serif;
            font-weight: 700; /* Traço sólido e espesso para máxima nitidez em térmica 203 DPI */
            font-size: 13px;
            width: 340px;
            max-width: 100%;
            margin: 0 auto;
            padding: 16px 14px;
            line-height: 1.35;
            color: #000000;
            background: #ffffff;
            overflow-x: hidden;
        }
        .header {
            text-align: center;
            border-bottom: 1.5px dashed #000000;
            padding-bottom: 5px;
            margin-bottom: 5px;
        }
        .empresa-nome {
            font-weight: 900;
            font-size: 17px;
            margin-bottom: 3px;
            text-transform: uppercase;
            letter-spacing: 0.2px;
            line-height: 1.2;
        }
        .empresa-dados {
            font-weight: 700;
            font-size: 12px;
            margin: 2px 0;
            color: #000000;
        }
        .titulo {
            text-align: center;
            font-weight: 900;
            font-size: 15px;
            margin: 6px 0 4px 0;
            text-transform: uppercase;
            letter-spacing: 0.2px;
        }
        .linha {
            border-bottom: 1.5px dashed #000000;
            margin: 5px 0;
            padding-bottom: 2px;
        }
        .item {
            margin: 6px 0;
        }
        .item-descricao {
            font-weight: 800;
            font-size: 13.5px;
            text-transform: uppercase;
            margin-bottom: 2px;
            line-height: 1.25;
            word-break: break-word;
        }
        .item-detalhes {
            font-weight: 700;
            font-size: 12.5px;
            display: flex;
            justify-content: space-between;
            align-items: baseline;
            gap: 6px;
            color: #000000;
        }
        .item-detalhes span:last-child {
            white-space: nowrap;
            font-weight: 800;
        }
        .resumo-linha {
            display: flex;
            justify-content: space-between;
            align-items: baseline;
            gap: 6px;
            margin-bottom: 3px;
            font-size: 12.5px;
            font-weight: 700;
            color: #000000;
        }
        .resumo-linha span:last-child {
            white-space: nowrap;
            font-weight: 800;
        }
        .total {
            text-align: right;
            font-weight: 900;
            font-size: 17px;
            margin-top: 6px;
            padding-top: 5px;
            border-top: 2px solid #000000;
            color: #000000;
            white-space: nowrap;
        }
        .pagamento {
            margin: 6px 0;
            padding: 5px 0;
            border-top: 1.5px dashed #000000;
            border-bottom: 1.5px dashed #000000;
            font-weight: 700;
            font-size: 12.5px;
            color: #000000;
        }
        .pagamento-tipo {
            font-weight: 900;
            margin-bottom: 3px;
            font-size: 13px;
        }
        .footer {
            text-align: center;
            font-weight: 700;
            font-size: 12px;
            margin-top: 8px;
            padding-top: 5px;
            border-top: 1.5px dashed #000000;
            color: #000000;
        }
        .data-hora {
            text-align: center;
            font-weight: 700;
            font-size: 12px;
            margin: 3px 0;
            color: #000000;
        }
        .separador {
            border-bottom: 1.5px dashed #000000;
            height: 0;
            margin: 6px 0;
            overflow: hidden;
            font-size: 0;
            line-height: 0;
        }
        .tabela-parcelas {
            margin: 8px 0;
            width: 100%;
            border-collapse: collapse;
            font-size: 12px;
            font-weight: 700;
        }
        .tabela-parcelas th,
        .tabela-parcelas td {
            border: 1.5px solid #000000;
            padding: 3px;
            text-align: left;
            color: #000000;
        }
        .tabela-parcelas th {
            background-color: #ffffff;
            font-weight: 900;
        }
            font-weight: 900;
            text-align: center;
        }
        .tabela-parcelas .col-par {
            width: 15%;
            text-align: center;
        }
        .tabela-parcelas .col-data {
            width: 45%;
            text-align: center;
        }
        .tabela-parcelas .col-valor {
            width: 40%;
            text-align: right;
        }
        .parcela-paga {
            text-decoration: line-through;
            color: #000000;
        }
    </style>
</head>
<body>
    <div class="header">
        <div class="empresa-nome">${dadosEmpresa.nome_loja || dadosEmpresa.nome}</div>
        ${cpfCnpjFormatado ? `<div class="empresa-dados">${isCNPJ ? 'CNPJ' : 'CPF'}: ${cpfCnpjFormatado}</div>` : ''}
        ${endereco ? `<div class="empresa-dados">${endereco}</div>` : ''}
        ${cidade ? `<div class="empresa-dados">${cidade}</div>` : ''}
        ${telefoneFormatado ? `<div class="empresa-dados">Fone: ${telefoneFormatado}</div>` : ''}
    </div>
    
    <div class="titulo">COMPROVANTE DE VENDA</div>
    
    <div class="data-hora">
        ${dataHora}
    </div>
    
    <div style="text-align: center; font-weight: 900; font-size: 13.5px; margin: 5px 0;">
        VENDA Nº: ${(() => {
            const idFinal = dadosVenda.id || 
                            dadosVenda.venda_id ||
                            dadosPedido.venda_id || 
                            dadosPedido.pedido_id ||
                            dadosPedido.id || 
                            dadosVenda.prest_vendas_id || 
                            dadosPedido.prest_vendas_id || 
                            (dadosVenda.data && dadosVenda.data.id) || 
                            (dadosPedido.data && dadosPedido.data.id) || 
                            (dadosPedido.venda_dados_completos && dadosPedido.venda_dados_completos.id) ||
                            (dadosVenda.venda && dadosVenda.venda.id) || 
                            '???';
            return String(idFinal).toUpperCase().substring(0, 8);
        })()}
    </div>
    
    ${dadosPedido.cliente ? `
    <div class="separador"></div>
    <div style="margin: 6px 0;">
        <div style="font-weight: 900; font-size: 12.5px; margin-bottom: 3px;">CLIENTE:</div>
        <div style="font-size: 12.5px; font-weight: 700; line-height: 1.35;">
            <div><strong>${dadosPedido.cliente.nome || dadosPedido.cliente.nome_completo || 'Cliente'}</strong></div>
            ${dadosPedido.cliente.cpf ? `<div>CPF: ${formatarCpfCnpj(dadosPedido.cliente.cpf)}</div>` : ''}
            ${dadosPedido.cliente.telefone ? `<div>Fone: ${formatarTelefone(dadosPedido.cliente.telefone)}</div>` : ''}
            ${dadosPedido.cliente.endereco ? `<div>${dadosPedido.cliente.endereco}${dadosPedido.cliente.numero ? ', ' + dadosPedido.cliente.numero : ''}${dadosPedido.cliente.complemento ? ' - ' + dadosPedido.cliente.complemento : ''}</div>` : ''}
            ${dadosPedido.cliente.bairro ? `<div>${dadosPedido.cliente.bairro}` : ''}${dadosPedido.cliente.cidade ? ` - ${dadosPedido.cliente.cidade}` : ''}${dadosPedido.cliente.estado ? `/${dadosPedido.cliente.estado}` : ''}</div>
            ${dadosPedido.cliente.cep ? `<div>CEP: ${dadosPedido.cliente.cep.replace(/^(\d{5})(\d{3})$/, '$1-$2')}</div>` : ''}
        </div>
    </div>
    ` : ''}

    ${dadosPedido.cpf_consumidor ? `
    <div style="margin: 5px 0; padding: 5px 0; border-top: 1.5px dashed #000;">
        <div style="font-weight: 900; font-size: 12px;">CONSUMIDOR CPF:</div>
        <div style="font-size: 12.5px; font-weight: 700;">${dadosPedido.cpf_consumidor}</div>
    </div>
    ` : ''}
    
    <div class="separador"></div>
    
    ${itensComprovante.map(item => {
        // Normalização de campos (compatível com frontend e backend/snake_case)
        // ✅ CORREÇÃO: Priorizar preço promocional (preco_final) se disponível
        const preco = parseFloat(item.preco_final || item.preco || item.preco_venda_sugerido || item.preco_unitario || item.preco_unitario_venda || 0);
        const qtd = parseFloat(item.quantidade || 0);
        
        // Subtotal Bruto
        const subtotalBruto = preco * qtd;
        
        // Processa desconto
        let descontoValor = parseFloat(item.descontoValor || item.desconto_valor || 0);
        let descontoPercentual = parseFloat(item.descontoPercentual || item.desconto_percentual || 0);
        
        let valorDesconto = 0;
        if (descontoValor > 0) {
            valorDesconto = descontoValor;
        } else if (descontoPercentual > 0) {
            valorDesconto = subtotalBruto * (descontoPercentual / 100);
        }
        
        // Total Líquido do Item
        const subtotalLiquido = Math.max(0, subtotalBruto - valorDesconto);
        
        const nomeProduto = item.nome || item.descricao || item.nome_produto || (item.produto ? item.produto.nome : 'Produto');
        
        return `
        <div class="item">
            <div class="item-descricao">${nomeProduto}</div>
            <div class="item-detalhes">
                <span>${qtd.toFixed(2)} ${item.unidade_medida || 'un'} x ${formatarValor(preco)}</span>
                <span>${formatarValor(subtotalBruto)}</span>
            </div>
            ${valorDesconto > 0 ? `
            <div class="item-detalhes" style="color: #000000; font-weight: 700; font-size: 11px; margin-top: 1px;">
                <span>Desconto (${descontoPercentual > 0 ? descontoPercentual.toFixed(2).replace('.', ',') + '%' : 'R$'})</span>
                <span>-${formatarValor(valorDesconto)}</span>
            </div>` : ''}
        </div>
    `;
    }).join('')}
    
    <div class="separador"></div>
    
    <div style="margin-bottom: 5px;">
        <div class="resumo-linha">
            <span>TOTAL DE ITENS:</span>
            <span>${itensComprovante.length}</span>
        </div>
        <div class="resumo-linha">
            <span>TOTAL DE PEÇAS:</span>
            <span>${itensComprovante.reduce((acc, item) => acc + (parseFloat(item.quantidade) || 0), 0)}</span>
        </div>
        ${totalDescontos > 0 ? `
        <div class="resumo-linha">
            <span>SUBTOTAL BRUTO:</span>
            <span>${formatarMoeda(subtotalGeral)}</span>
        </div>
        <div class="resumo-linha">
            <span>DESCONTOS NOS ITENS:</span>
            <span>-${formatarMoeda(totalDescontos)}</span>
        </div>
        ` : ''}
        <div class="resumo-linha">
            <span>SUBTOTAL:</span>
            <span>${formatarMoeda(subtotalItensLiquido)}</span>
        </div>
        ${descontoGlobalValor > 0 ? `
        <div class="resumo-linha">
            <span>DESCONTO VENDA${(descontoGlobalTipo === 'porcentagem' || descontoGlobalTipo === '%') ? ' (%)' : ''}:</span>
            <span>-${formatarMoeda(descontoGlobalValor)}</span>
        </div>
        ${descontoGlobalObs ? `<div style="font-size: 11.5px; color: #000000; font-weight: 700; text-align: right; margin-bottom: 2px;">(${descontoGlobalObs})</div>` : ''}
        ` : ''}
        ${acrescimoValor > 0 ? `
        <div class="resumo-linha">
             <span>ACRÉSCIMO / TAXAS${acrescimoTipo ? ' (' + acrescimoTipo + ')' : ''}:</span>
             <span>+${formatarMoeda(acrescimoValor)}</span>
        </div>
        ${acrescimoObs ? `<div style="font-size: 11.5px; color: #000000; font-weight: 700; text-align: right; margin-bottom: 2px;">(${acrescimoObs})</div>` : ''}
        ` : ''}
    </div>

    <div class="total">
        TOTAL: ${valorFormatado}
    </div>
    
    <div class="pagamento">
        ${(() => {
            const parcelas = dadosVenda.parcelas || dadosPedido.parcelas || [];
            const isMultiplo = (dadosPedido.forma_pagamento === 'Múltiplas Formas' || dadosVenda.forma_pagamento_nome === 'Múltiplas Formas');
            if (isMultiplo && parcelas.length > 0) {
                let htmlDetail = '<div class="pagamento-tipo">FORMA DE PAGAMENTO: Múltiplas Formas</div>';
                parcelas.forEach((p, idx) => {
                    const nomeForma = p.formaPagamento?.nome || 'Forma ' + (idx + 1);
                    const val = parseFloat(p.valor_parcela || 0);
                    htmlDetail += `<div class="resumo-linha" style="padding-left: 4px;"><span>• ${nomeForma}</span><span>${formatarMoeda(val)}</span></div>`;
                });
                htmlDetail += `<div class="separador"></div>`;
                htmlDetail += `<div class="resumo-linha" style="font-weight: 900;"><span>TOTAL PAGO:</span><span>${valorFormatado}</span></div>`;
                return htmlDetail;
            }
            const fpResolvida = dadosPedido.forma_pagamento
                || dadosVenda.forma_pagamento_nome
                || (dadosVenda.formaPagamento && dadosVenda.formaPagamento.nome)
                || (Array.isArray(window.formasPagamento) && dadosPedido.forma_pagamento_id
                    ? (window.formasPagamento.find(f => String(f.id) === String(dadosPedido.forma_pagamento_id))?.nome || null)
                    : null)
                || (dadosPedido.tipo_pagamento_selecionado ? String(dadosPedido.tipo_pagamento_selecionado).replace(/_/g, ' ') : null)
                || 'Não informado';
            return `
                <div class="pagamento-tipo">FORMA DE PAGAMENTO: ${fpResolvida}</div>
                <div style="font-size: 12.5px; font-weight: 800;">${(dadosPedido.numero_parcelas || 1) === 1 ? `VALOR PAGO: ${valorFormatado}` : `${dadosPedido.numero_parcelas}x de ${formatarMoeda(valorTotal / dadosPedido.numero_parcelas)}`}</div>
            `;
        })()}
    </div>

    ${dadosPedido.observacoes ? `
    <div style="margin: 6px 0; padding-top: 4px;">
        <div style="font-weight: 900; font-size: 12.5px; margin-bottom: 2px;">OBSERVAÇÕES:</div>
        <div style="font-size: 12.5px; font-weight: 700; line-height: 1.35; word-break: break-word;">${dadosPedido.observacoes}</div>
    </div>
    ` : ''}
    
    ${(() => {
        const temParcelas = dadosPedido.parcelas && Array.isArray(dadosPedido.parcelas) && dadosPedido.parcelas.length > 0;
        const numeroParcelas = dadosPedido.numero_parcelas || 0;
        const isMultiplo = (dadosPedido.forma_pagamento === 'Múltiplas Formas' || dadosVenda.forma_pagamento_nome === 'Múltiplas Formas');
        
        // ✅ Só mostra tabela se houver parcelas E a venda for parcelada (mais de 1 parcela) E não for pagamento múltiplo
        const deveMostrar = temParcelas && numeroParcelas > 1 && !isMultiplo;
        
        console.log('[PIX] 🔍 Verificando se deve mostrar parcelas:', {
            temParcelas,
            numeroParcelas,
            deveMostrar,
            quantidade_parcelas_array: dadosPedido.parcelas?.length || 0
        });
        
        // Se não deve mostrar (venda à vista ou sem parcelas), retorna vazio
        if (!deveMostrar) {
            console.log('[PIX] ℹ️ Venda à vista ou sem parcelas. Tabela de parcelas não será exibida.');
            return '';
        }
        
        return `
    <div class="separador" style="margin-top: 10px;">--------------------------------</div>
    <div style="margin-top: 10px;">
        <div style="font-weight: bold; text-align: center; margin-bottom: 5px; font-size: 11px;">PARCELAS</div>
        <table class="tabela-parcelas">
            <thead>
                <tr>
                    <th style="width: 15%; text-align: center;">PAR.</th>
                    <th style="width: 45%; text-align: center;">DT VENCIMENTO</th>
                    <th style="width: 40%; text-align: right;">VALOR PREST.</th>
                </tr>
            </thead>
            <tbody>
                ${dadosPedido.parcelas.map((parcela, index) => {
                    try {
                        const dataVenc = new Date(parcela.data_vencimento);
                        if (isNaN(dataVenc.getTime())) {
                            console.error('[PIX] ❌ Data inválida para parcela', index + 1, ':', parcela.data_vencimento);
                            return '';
                        }
                        const dataFormatada = String(dataVenc.getDate()).padStart(2, '0') + '/' + 
                                            String(dataVenc.getMonth() + 1).padStart(2, '0') + '/' +
                                            String(dataVenc.getFullYear());
                        const valorParcela = parseFloat(parcela.valor_parcela || 0).toFixed(2).replace('.', ',');
                        const numeroParcela = String(index + 1).padStart(2, '0');
                        const isPaga = parcela.status_parcela_codigo === 'PAGA' || parcela.data_pagamento;
                        const classePaga = isPaga ? 'parcela-paga' : '';
                        
                        return `
                        <tr class="${classePaga}">
                            <td style="text-align: center;">${numeroParcela}</td>
                            <td style="text-align: center;">${dataFormatada}</td>
                            <td style="text-align: right;">${valorParcela}</td>
                        </tr>
                        `;
                    } catch (error) {
                        console.error('[PIX] ❌ Erro ao processar parcela', index + 1, ':', error, parcela);
                        return '';
                    }
                }).filter(row => row !== '').join('')}
            </tbody>
        </table>
    </div>
    `;
    })()}
    
    ${pixQrCode ? `
    <div style="text-align: center; margin: 10px 0; border-top: 1px dashed #000; padding-top: 8px;">
        <div style="font-size: 10px; font-weight: bold; margin-bottom: 4px;">PAGUE COM PIX</div>
        <img src="https://api.qrserver.com/v1/create-qr-code/?size=120x120&data=${encodeURIComponent(pixQrCode)}" 
             width="120" height="120" alt="QR PIX" style="display: block; margin: 0 auto;" />
    </div>
    ` : ''}

    <div class="footer">
        <div>Obrigado pela preferencia!</div>
        <div style="margin-top: 5px;">${dadosEmpresa.nome_loja || dadosEmpresa.nome}</div>
    </div>
    
    <div class="separador" style="margin-top: 10px;">================================</div>
</body>
</html>
    `;
    
    // Armazena dados globais para as funcoes de impressao e compartilhamento
    window.dadosComprovanteAtual = {
        carrinho: itensComprovante,
        dadosPedido,
        dadosEmpresa,
        valorTotal,
        dataHora,
        acrescimoValor,
        acrescimoTipo,
        acrescimoObs,
        descontoGlobalValor,
        descontoGlobalTipo,
        descontoGlobalObs,
        subtotalGeral,
        subtotalItensLiquido,
        totalDescontos,
        htmlComprovante: html // armazena HTML para impressao direta
    };

    // Exibe preview do comprovante no modal via iframe inline (SEM html2canvas)
    // Isso garante texto nativo na impressora termica — sem conversao para imagem
    const container = document.getElementById('comprovante-container');
    if (container) {
        const previewIframe = document.createElement('iframe');
        previewIframe.style.width = '100%';
        previewIframe.style.maxWidth = '340px';
        previewIframe.style.height = '500px';
        previewIframe.style.border = '1px solid #e5e7eb';
        previewIframe.style.borderRadius = '8px';
        previewIframe.style.margin = '0 auto';
        previewIframe.style.display = 'block';
        previewIframe.style.backgroundColor = '#ffffff';
        container.innerHTML = '';
        container.appendChild(previewIframe);
        previewIframe.contentDocument.open();
        previewIframe.contentDocument.write(html);
        previewIframe.contentDocument.close();
    }

    // Abre o modal
    const modal = document.getElementById('modal-comprovante');
    if (modal) {
        modal.classList.remove('hidden');
    }

    console.log('[PIX] ✅ Comprovante gerado com sucesso (texto nativo, sem html2canvas)');
}

/**
 * Gera texto formatado para impressoras térmicas (32/48 colunas)
 */
function gerarTextoComprovante() {
    if (!window.dadosComprovanteAtual) return '';
    
    const dadosAtual = window.dadosComprovanteAtual || {};
    const carrinho = dadosAtual.carrinho || [];
    const dadosPedido = dadosAtual.dadosPedido || {};
    const dadosEmpresa = dadosAtual.dadosEmpresa || {};
    const valorTotal = parseFloat(dadosAtual.valorTotal || 0);
    const dataHora = dadosAtual.dataHora || '';
    const subtotalGeral = parseFloat(dadosAtual.subtotalGeral || 0);
    const totalDescontos = parseFloat(dadosAtual.totalDescontos || 0);
    const subtotalItensLiquido = (dadosAtual.subtotalItensLiquido !== undefined && dadosAtual.subtotalItensLiquido !== null)
        ? parseFloat(dadosAtual.subtotalItensLiquido)
        : Math.max(0, subtotalGeral - totalDescontos);
    const descontoGlobalValor = parseFloat(dadosAtual.descontoGlobalValor || 0);
    const descontoGlobalTipo = dadosAtual.descontoGlobalTipo || '';
    const descontoGlobalObs = dadosAtual.descontoGlobalObs || '';
    const acrescimoValor = parseFloat(dadosAtual.acrescimoValor || 0);
    const acrescimoTipo = dadosAtual.acrescimoTipo || '';
    const acrescimoObs = dadosAtual.acrescimoObs || '';
    
    // ✅ CORREÇÃO: Extrai dadosVenda de dadosPedido (igual à função gerarComprovanteVenda)
    const dadosVenda = dadosPedido.venda || dadosPedido;
    
    const largura = 32; // Colunas (padrão 58mm)
    const linhaSeparadora = '-'.repeat(largura);
    
    let texto = '';
    
    // Função center
    const center = (str) => {
        if (!str) return '';
        const spaces = Math.max(0, Math.floor((largura - str.length) / 2));
        return ' '.repeat(spaces) + str;
    };
    
    // Função para duas colunas (Esquerda direita)
    const row = (left, right) => {
        const lLen = left.length;
        const rLen = right.length;
        const spaces = Math.max(1, largura - lLen - rLen);
        return left + ' '.repeat(spaces) + right;
    };

    // Função para duas colunas com pontos de preenchimento (Esquerda ... Direita)
    const rowDots = (left, right) => {
        const lLen = left.length;
        const rLen = right.length;
        const dotsCount = Math.max(1, largura - lLen - rLen);
        return left + '.'.repeat(dotsCount) + right;
    };

    // Cabeçalho
    texto += center(removerAcentos(dadosEmpresa.nome_loja || 'LOJA').toUpperCase()) + '\n';
    if(dadosEmpresa.cpf_cnpj) texto += center(formatarCpfCnpj(dadosEmpresa.cpf_cnpj)) + '\n';
    
    // Novo: Endereço (se houver)
    if (dadosEmpresa.endereco) {
        texto += center(removerAcentos(dadosEmpresa.endereco).toUpperCase()) + '\n';
        const bairroCidade = (dadosEmpresa.bairro ? dadosEmpresa.bairro + ', ' : '') + 
                             (dadosEmpresa.cidade ? dadosEmpresa.cidade : '');
        if (bairroCidade) {
            texto += center(removerAcentos(bairroCidade).toUpperCase()) + '\n';
        }
    } else if (dadosEmpresa.endereco_completo) {
        const endPartes = dadosEmpresa.endereco_completo.split(',');
        endPartes.forEach(parte => {
            if (parte.trim()) texto += center(removerAcentos(parte.trim()).toUpperCase()) + '\n';
        });
    }

    // Novo: Telefone (se houver)
    if (dadosEmpresa.telefone) {
        texto += center(`TEL: ${formatarTelefone(dadosEmpresa.telefone)}`) + '\n';
    }
    if (dadosEmpresa.endereco_completo || dadosEmpresa.endereco) {
        const end = removerAcentos(dadosEmpresa.endereco_completo || dadosEmpresa.endereco);
        texto += center(end.substring(0, largura)) + '\n';
    }
    
    texto += linhaSeparadora + '\n';
    
    // Número da Venda / ID
    const idVendaBruto = dadosVenda.id || dadosPedido.id || dadosPedido.venda_id || dadosPedido.codigo_pedido || '';
    const idVenda = String(idVendaBruto);
    // Se for UUID, pega os primeiros 8 caracteres para caber na impressora
    const numVenda = idVenda.length > 20 ? idVenda.substring(0, 8).toUpperCase() : idVenda;
    
    texto += center(`VENDA Nº: ${numVenda}`) + '\n';
    texto += center(dataHora) + '\n';
    texto += linhaSeparadora + '\n';
    
    const itensComprovante = (Array.isArray(carrinho) && carrinho.length > 0)
        ? carrinho
        : (dadosPedido.itens || dadosPedido.carrinho || []);
        
    // Itens
    itensComprovante.forEach(item => {
        const nome = removerAcentos(item.nome || item.descricao || 'Produto').substring(0, largura).toUpperCase();
        texto += nome + '\n';
        
        const qtd = parseFloat(item.quantidade || 0);
        // ✅ Preço correto (com promoção)
        const preco = parseFloat(item.preco_final || item.preco || item.preco_venda_sugerido || item.preco_unitario || 0);
        const totalItem = qtd * preco;
        
        texto += row(`${qtd} ${item.unidade_medida || 'un'} x ${preco.toFixed(2)}`, `R$ ${totalItem.toFixed(2)}`) + '\n';
    });
    
    texto += linhaSeparadora + '\n';
    
    // Subtotal, Itens, Peças, Descontos e Acréscimos (Texto)
    const totalItensTxt = itensComprovante.length;
    const totalPecasTxt = itensComprovante.reduce((acc, item) => acc + (parseFloat(item.quantidade) || 0), 0);
    texto += row("TOTAL DE ITENS", `${totalItensTxt}`) + '\n';
    texto += row("TOTAL DE PECAS", `${totalPecasTxt}`) + '\n';
    if (totalDescontos > 0) {
        texto += row("SUBTOTAL BRUTO", `R$ ${subtotalGeral.toFixed(2).replace('.', ',')}`) + '\n';
        texto += row("DESCONTOS ITENS", `-${totalDescontos.toFixed(2).replace('.', ',')}`) + '\n';
    }
    const subLiq = subtotalItensLiquido;
    texto += row("SUBTOTAL", `R$ ${subLiq.toFixed(2).replace('.', ',')}`) + '\n';
    if (descontoGlobalValor > 0) {
        const tipoDesc = (descontoGlobalTipo === 'porcentagem' || descontoGlobalTipo === '%') ? ' (%)' : '';
        const labelDesc = `DESCONTO VENDA${tipoDesc}`;
        texto += row(labelDesc.substring(0, 18), `-${descontoGlobalValor.toFixed(2).replace('.', ',')}`) + '\n';
        if (descontoGlobalObs) texto += center(`(${removerAcentos(descontoGlobalObs).substring(0, largura)})`) + '\n';
    }
    if (acrescimoValor > 0) {
        const tipoAcr = acrescimoTipo ? ` (${acrescimoTipo})` : '';
        const labelAcr = `ACRESCIMO / TAXAS${tipoAcr}`;
        texto += row(labelAcr.substring(0, 18), `+R$ ${acrescimoValor.toFixed(2).replace('.', ',')}`) + '\n';
        if (acrescimoObs) texto += center(`(${acrescimoObs})`) + '\n';
    }
    
    // Totais
    texto += row("TOTAL", `R$ ${valorTotal.toFixed(2).replace('.', ',')}`) + '\n';
    texto += linhaSeparadora + '\n';
    
    const parcelas = dadosVenda.parcelas || dadosPedido.parcelas || [];
    const isMultiplo = (dadosPedido.forma_pagamento === 'Múltiplas Formas' || dadosVenda.forma_pagamento_nome === 'Múltiplas Formas');
    if (isMultiplo && parcelas.length > 0) {
        parcelas.forEach((p, idx) => {
            const nomeForma = p.formaPagamento?.nome || 'Forma ' + (idx + 1);
            const val = parseFloat(p.valor_parcela || 0);
            texto += rowDots(removerAcentos(nomeForma).toUpperCase(), val.toFixed(2).replace('.', ',')) + '\n';
        });
        texto += linhaSeparadora + '\n';
        texto += rowDots("TOTAL PAGO", valorTotal.toFixed(2).replace('.', ',')) + '\n';
    } else {
        const formaPgto = removerAcentos(dadosPedido.forma_pagamento || dadosVenda.forma_pagamento_nome || 'DINHEIRO').toUpperCase();
        texto += row("PAGAMENTO", formaPgto) + '\n';
        texto += row("TOTAL PAGO", valorTotal.toFixed(2).replace('.', ',')) + '\n';
    }
    
    // CPF do Consumidor (se informado)
    if (dadosPedido.cpf_consumidor) {
        texto += linhaSeparadora + '\n';
        const cpfConsDigitos = dadosPedido.cpf_consumidor.replace(/\D/g, '');
        const cpfConsFmt = cpfConsDigitos.length === 11
            ? cpfConsDigitos.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
            : dadosPedido.cpf_consumidor;
        texto += 'CONSUMIDOR CPF: ' + cpfConsFmt + '\n';
    }

    // Observacoes
    if (dadosPedido.observacoes) {
        texto += linhaSeparadora + '\n';
        texto += "OBSERVACOES:\n";
        texto += removerAcentos(dadosPedido.observacoes).toUpperCase() + '\n';
    }
    
    // Rodape
    texto += '\n\n' + center("OBRIGADO PELA PREFERENCIA!") + '\n\n\n';
    
    // Sanitização final para garantir apenas ASCII e caracteres seguros
    return sanitizarParaImpressora(texto);
}

/**
 * Remove caracteres especiais e garante compatibilidade com impressoras térmicas
 */
function sanitizarParaImpressora(str) {
    if (!str) return "";
    return str
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "") // Remove acentos
        .replace(/[^\x20-\x7E\n]/g, "") // Remove tudo que não for ASCII imprimível ou quebra de linha
        .replace(/\r\n/g, "\n") // Normaliza quebras de linha
        .replace(/\r/g, "\n"); // Normaliza quebras de linha
}

// ============== AÇÕES DOS BOTÕES ==============

window.imprimirComprovanteTexto = function() {
    try {
        const texto = gerarTextoComprovante();
        if (!texto) {
            alert('Erro ao gerar texto para impressao.');
            return;
        }
        
        // Encode URL
        const encodedText = encodeURIComponent(texto);
        
        // Tenta obter Logo URL Absoluta
        let urlLogoParam = '';
        try {
            if (window.dadosComprovanteAtual && 
                window.dadosComprovanteAtual.dadosEmpresa && 
                window.dadosComprovanteAtual.dadosEmpresa.logo_url) {
                const logoRelativo = window.dadosComprovanteAtual.dadosEmpresa.logo_url;
                const logoAbsoluto = new URL(logoRelativo, window.location.href).href;
                urlLogoParam = `&logo=${encodeURIComponent(logoAbsoluto)}`;
                console.log('[Print] Logo URL:', logoAbsoluto);
            }
        } catch (e) {
            console.warn('[Print] Falha ao processar URL do logo:', e);
        }
        
        // Detecção de ambiente móvel/aplicativo
        const isPulseApp = window.flutter_inappwebview !== undefined;
        const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
        
        if (isPulseApp || isMobile) {
            // Deep Link para o App Flutter (printapp://)
            const deepLink = `printapp://print?data=${encodedText}${urlLogoParam}`;
            console.log('[Print] Ambientes moveis/app detectados. Abrindo Deep Link:', deepLink.substring(0, 60) + '...');
            window.location.href = deepLink;
            
            // Fallback: se o app nao abrir em 2.5s, usa window.print() com o HTML do comprovante
            setTimeout(() => {
                // Verifica se ainda estamos na mesma pagina (app nao foi aberto)
                if (document.visibilityState === 'visible') {
                    console.log('[Print] App nao detectado no mobile, usando fallback...');
                    abrirJanelaImpressao();
                }
            }, 2500);
        } else {
            // No desktop, executa diretamente a impressão padrão
            console.log('[Print] Ambiente desktop detectado, abrindo impressao direta...');
            abrirJanelaImpressao();
        }
        
    } catch (e) {
        console.error('[Print] Erro:', e);
        alert('Erro ao processar impressao: ' + e.message);
    }
};

// Função auxiliar para abrir a janela de impressão com o HTML nítido do comprovante
function abrirJanelaImpressao() {
    if (window.dadosComprovanteAtual && window.dadosComprovanteAtual.htmlComprovante) {
        // Sem parâmetros de tamanho (width/height) para abrir em uma nova aba ao invés de janela popup
        const win = window.open('', '_blank');
        if (win) {
            win.document.write(window.dadosComprovanteAtual.htmlComprovante);
            win.document.close();
            win.focus();
            const isMobile = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
            if (!isMobile) {
                win.onafterprint = () => {
                    try { win.close(); } catch (_) {}
                };
            }
            setTimeout(() => {
                win.print();
            }, 350);
        } else {
            alert('Não foi possível abrir a janela de impressão. Verifique se os popups estão permitidos neste navegador.');
        }
    } else {
        alert('Conteúdo do comprovante não disponível.');
    }
}

window.compartilharComprovanteImagem = async function() {
    if (!window.comprovanteImagem || !window.comprovanteImagem.blob) {
        alert('Imagem do comprovante não disponível.');
        return;
    }
    
    try {
        // Verifica se está rodando dentro do App Pulse (Android)
        const isPulseApp = window.flutter_inappwebview !== undefined;
        
        if (isPulseApp) {
            console.log('[Share] 📱 Detectado App Pulse. Usando ponte nativa...');
            
            // Converte Blob para Base64
            const reader = new FileReader();
            reader.readAsDataURL(window.comprovanteImagem.blob);
            reader.onloadend = function() {
                const base64data = reader.result;
                
                // Envia para o Flutter via ponte
                window.flutter_inappwebview.callHandler('PulseBridge', 'shareImage', {
                    base64: base64data,
                    fileName: 'comprovante_venda.png'
                }).then(function(result) {
                    console.log('[Share] ✅ Resposta da ponte nativa:', result);
                    if (result && !result.success) {
                        alert('Erro ao compartilhar via App: ' + result.error);
                    }
                });
            };
            return;
        }

        // Fallback para Navegador Web comum
        if (navigator.share) {
            console.log('[Share] 🌐 Usando Web Share API...');
            const file = new File([window.comprovanteImagem.blob], 'comprovante.png', { type: 'image/png' });
            
            await navigator.share({
                title: 'Comprovante de Venda',
                text: 'Segue o seu comprovante de venda. Obrigado pela preferência!',
                files: [file]
            });
            console.log('[Share] ✅ Compartilhado via Web Share');
        } else {
            // Se não suportar share, oferece download
            const url = window.comprovanteImagem.url;
            const a = document.createElement('a');
            a.href = url;
            a.download = 'comprovante_venda.png';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            alert('Compartilhamento direto não suportado neste navegador. O comprovante foi baixado. Você pode enviá-lo manualmente pelo WhatsApp.');
        }
    } catch (e) {
        if (e.name !== 'AbortError') {
             console.error('[Share] ❌ Erro:', e);
             alert('Erro ao compartilhar: ' + e.message);
        }
    }
};

/**
 * Formata data e hora para o comprovante
 */
function formatarDataHora(data) {
    const dia = String(data.getDate()).padStart(2, '0');
    const mes = String(data.getMonth() + 1).padStart(2, '0');
    const ano = data.getFullYear();
    const hora = String(data.getHours()).padStart(2, '0');
    const minuto = String(data.getMinutes()).padStart(2, '0');
    const segundo = String(data.getSeconds()).padStart(2, '0');
    
    return `${dia}/${mes}/${ano} ${hora}:${minuto}:${segundo}`;
}

/**
 * Formata valor monetário
 */
function formatarMoeda(valor) {
    return `R$ ${parseFloat(valor).toFixed(2).replace('.', ',')}`;
}

/**
 * Formata CPF ou CNPJ
 */
function formatarCpfCnpj(cpfCnpj) {
    if (!cpfCnpj) return '';
    const limpo = cpfCnpj.replace(/[^\d]/g, '');
    
    if (limpo.length === 11) {
        // CPF: 000.000.000-00
        return limpo.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
    } else if (limpo.length === 14) {
        // CNPJ: 00.000.000/0000-00
        return limpo.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
    }
    
    return cpfCnpj;
}

/**
 * Formata telefone
 */
function formatarTelefone(telefone) {
    if (!telefone) return '';
    const limpo = telefone.replace(/[^\d]/g, '');
    
    if (limpo.length === 11) {
        // (00) 00000-0000
        return limpo.replace(/^(\d{2})(\d{5})(\d{4})$/, '($1) $2-$3');
    } else if (limpo.length === 10) {
        // (00) 0000-0000
        return limpo.replace(/^(\d{2})(\d{4})(\d{4})$/, '($1) $2-$3');
    }
    
    return telefone;
}

// Exporta para garantir acesso no app.js
window.mostrarModalPixEstatico = mostrarModalPixEstatico;
window.gerarComprovanteVenda = gerarComprovanteVenda;

/**
 * Gera e abre o comprovante de venda em formato A4 para impressão ou download HTML
 */
window.gerarVendaA4 = function() {
    if (!window.dadosComprovanteAtual) {
        alert("Dados da venda não disponíveis.");
        return;
    }

    const { carrinho, dadosPedido, dadosEmpresa, valorTotal, dataHora, acrescimoValor, totalDescontos } = window.dadosComprovanteAtual;
    const dadosVenda = dadosPedido.venda || dadosPedido;

    // Formatação de valores
    const formatMoney = (val) => Number(val).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

    // Itens da tabela
    const itensHtml = carrinho.map((item, index) => {
        const preco = parseFloat(item.preco_final || item.preco || item.preco_venda_sugerido || item.preco_unitario || item.preco_unitario_venda || 0);
        const qtd = parseFloat(item.quantidade || 0);
        const subtotal = preco * qtd;
        
        let desconto = 0;
        if (item.descontoValor > 0) desconto = parseFloat(item.descontoValor);
        else if (item.descontoPercentual > 0) desconto = subtotal * (parseFloat(item.descontoPercentual) / 100);
        else if (item.desconto_valor > 0) desconto = parseFloat(item.desconto_valor);
        else if (item.desconto_percentual > 0) desconto = subtotal * (parseFloat(item.desconto_percentual) / 100);
        
        const totalLiquido = Math.max(0, subtotal - desconto);
        const nomeProduto = item.nome || item.descricao || item.nome_produto || (item.produto ? item.produto.nome : 'Produto');

        return `
            <tr class="${index % 2 === 0 ? 'bg-gray-50' : 'bg-white'} border-b">
                <td class="px-4 py-2 text-sm text-gray-700">${nomeProduto}</td>
                <td class="px-4 py-2 text-sm text-center text-gray-700">${qtd.toFixed(2)}</td>
                <td class="px-4 py-2 text-sm text-right text-gray-700">${formatMoney(preco)}</td>
                <td class="px-4 py-2 text-sm text-right text-gray-700 text-red-600">-${formatMoney(desconto)}</td>
                <td class="px-4 py-2 text-sm text-right font-bold text-gray-800">${formatMoney(totalLiquido)}</td>
            </tr>
        `;
    }).join("");

    // AJEITAR ID: Prioriza ID do servidor (venda_id/id) com extração robusta
    const idVenda = dadosVenda.id || 
                    dadosPedido.venda_id || 
                    dadosPedido.id || 
                    dadosVenda.prest_vendas_id || 
                    dadosPedido.prest_vendas_id || 
                    (dadosVenda.data && dadosVenda.data.id) || 
                    (dadosPedido.data && dadosPedido.data.id) || 
                    (dadosVenda.venda && dadosVenda.venda.id) || 
                    null;
                    
    let idExibicao = "???";
    if (idVenda) {
        const idStr = String(idVenda);
        idExibicao = (!isNaN(idVenda) && idStr.length < 15) ? idStr : (idStr.length > 20 ? idStr.substring(0, 8).toUpperCase() : idStr);
    }

    // HTML Completo A4
    const htmlContent = `
    <!DOCTYPE html>
    <html lang="pt-BR">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Comprovante de Venda #${idExibicao}</title>
        <script src="https://cdn.tailwindcss.com"></script>
        <script>
          tailwind.config = {
            theme: {
              extend: {
                colors: {
                  brand: {
                    50: 'var(--brand-50, #f0f7ff)',
                    100: 'var(--brand-100, #e0effe)',
                    200: 'var(--brand-200, #bae0fd)',
                    300: 'var(--brand-300, #7cc8fb)',
                    400: 'var(--brand-400, #38aaf7)',
                    500: 'var(--brand-500, #0e8ce9)',
                    600: 'var(--brand-600, #026ec7)',
                    700: 'var(--brand-700, #0358a1)',
                    800: 'var(--brand-800, #074b85)',
                    900: 'var(--brand-900, #0c3f6e)',
                    950: 'var(--brand-950, #082849)',
                  },
                }
              }
            }
          }
        </script>
        <style>
            ${document.getElementById('dynamic-theme-vars')?.innerHTML || ''}
            @media print {
                @page { size: A4; margin: 10mm; }
                body { margin: 0; padding: 0; -webkit-print-color-adjust: exact; }
                .no-print { display: none !important; }
                .break-inside-avoid { page-break-inside: avoid; }
            }
            body { font-family: 'Inter', sans-serif; background: #fff; color: #333; }
        </style>
    </head>
    <body class="bg-gray-100 min-h-screen p-8">
        
        <!-- Botões de Ação (Não aparecem na impressão) -->
        <div class="no-print fixed top-4 right-4 flex gap-2 z-50">
            <button onclick="window.print()" class="bg-brand-600 text-white px-4 py-2 rounded shadow hover:bg-brand-700 font-bold flex items-center gap-2">
                🖨️ Imprimir / Salvar PDF
            </button>
            <button onclick="downloadHtml()" class="bg-green-600 text-white px-4 py-2 rounded shadow hover:bg-green-700 font-bold flex items-center gap-2">
                📥 Baixar Arquivo HTML
            </button>
        </div>

        <!-- Folha A4 -->
        <div class="max-w-[210mm] mx-auto bg-white shadow-lg p-[10mm] min-h-[297mm] relative">
            
            <!-- Cabeçalho -->
            <div class="flex justify-between items-start border-b pb-6 mb-6">
                <div>
                    <h1 class="text-2xl font-bold text-gray-800 uppercase">${dadosEmpresa.nome_loja || "NOME DA EMPRESA"}</h1>
                    <div class="text-sm text-gray-600 mt-2 space-y-1">
                        ${dadosEmpresa.cpf_cnpj ? `<p>CNPJ/CPF: ${formatarCpfCnpj(dadosEmpresa.cpf_cnpj)}</p>` : ''}
                        ${dadosEmpresa.endereco ? `<p>${dadosEmpresa.endereco}, ${dadosEmpresa.cidade || ''}</p>` : ''}
                        ${dadosEmpresa.telefone ? `<p>Fone: ${formatarTelefone(dadosEmpresa.telefone)}</p>` : ''}
                    </div>
                </div>
                <div class="text-right">
                    <h2 class="text-xl font-bold text-brand-800">COMPROVANTE DE VENDA</h2>
                    <p class="text-gray-500 text-lg">#${idExibicao}</p>
                    <p class="text-sm text-gray-400 mt-1">Emissão: ${dataHora}</p>
                </div>
            </div>

            <!-- Dados do Cliente -->
            ${dadosPedido.cliente ? `
            <div class="bg-brand-50 p-4 rounded-lg mb-6 border border-brand-100 break-inside-avoid">
                <h3 class="text-brand-800 font-bold mb-2 uppercase text-sm border-b border-brand-200 pb-1">Dados do Cliente</h3>
                <div class="grid grid-cols-2 gap-4 text-sm">
                    <div>
                        <p><span class="font-semibold">Nome:</span> ${dadosPedido.cliente.nome}</p>
                        ${dadosPedido.cliente.cpf ? `<p><span class="font-semibold">CPF/CNPJ:</span> ${formatarCpfCnpj(dadosPedido.cliente.cpf)}</p>` : ''}
                    </div>
                    <div>
                        ${dadosPedido.cliente.telefone ? `<p><span class="font-semibold">Telefone:</span> ${formatarTelefone(dadosPedido.cliente.telefone)}</p>` : ''}
                        ${dadosPedido.cliente.endereco ? `<p><span class="font-semibold">Endereço:</span> ${dadosPedido.cliente.endereco}, ${dadosPedido.cliente.numero || 'S/N'}</p>` : ''}
                    </div>
                </div>
            </div>` : ''}

            <!-- Tabela de Itens -->
            <table class="w-full mb-6 border-collapse">
                <thead>
                    <tr class="bg-gray-800 text-white uppercase text-xs">
                        <th class="px-4 py-2 text-left rounded-tl-lg">Item / Descrição</th>
                        <th class="px-4 py-2 text-center">Qtd.</th>
                        <th class="px-4 py-2 text-right">Unitário</th>
                        <th class="px-4 py-2 text-right">Desconto</th>
                        <th class="px-4 py-2 text-right rounded-tr-lg">Total</th>
                    </tr>
                </thead>
                <tbody>
                    ${itensHtml}
                </tbody>
            </table>

            <!-- Totais e Pagamento -->
            <div class="flex justify-end mb-6 break-inside-avoid">
                <div class="w-1/2 bg-gray-50 p-4 rounded-lg border">
                    <div class="flex justify-between text-sm mb-1 text-gray-600">
                        <span>Subtotal:</span>
                        <span>${formatMoney(valorTotal + (totalDescontos || 0) - (acrescimoValor || 0))}</span>
                    </div>
                    ${totalDescontos > 0 ? `
                    <div class="flex justify-between text-sm mb-1 text-green-600">
                        <span>Desconto Total:</span>
                        <span>- ${formatMoney(totalDescontos)}</span>
                    </div>` : ''}
                    ${acrescimoValor > 0 ? `
                    <div class="flex justify-between text-sm mb-1 text-brand-600">
                        <span>Acréscimos:</span>
                        <span>+ ${formatMoney(acrescimoValor)}</span>
                    </div>` : ''}
                    <div class="flex justify-between text-xl font-bold text-gray-900 border-t pt-2 mt-2">
                        <span>TOTAL GERAL:</span>
                        <span>${formatMoney(valorTotal)}</span>
                    </div>
                    
                    <div class="mt-4 pt-4 border-t border-gray-200">
                         <p class="text-sm font-semibold text-gray-700">Forma de Pagamento:</p>
                         <p class="text-lg text-brand-700 font-bold uppercase">${dadosPedido.forma_pagamento || dadosVenda.forma_pagamento_nome || 'A Combinar'}</p>
                         ${dadosPedido.numero_parcelas > 1 ? `<p class="text-xs text-gray-500 mt-1">${dadosPedido.numero_parcelas}x de ${formatMoney(valorTotal / dadosPedido.numero_parcelas)}</p>` : ''}
                    </div>
                </div>
            </div>

            <!-- Observações -->
            ${dadosPedido.observacoes ? `
            <div class="border-t-2 border-dashed border-gray-300 pt-4 mb-6 break-inside-avoid">
                <h4 class="font-bold text-gray-700 mb-1 uppercase text-sm">Observações:</h4>
                <p class="text-sm text-gray-600 bg-yellow-50 p-3 rounded border border-yellow-100 italic">
                    ${dadosPedido.observacoes}
                </p>
            </div>` : ''}

            <!-- Rodapé -->
            <div class="absolute bottom-10 left-0 w-full text-center text-xs text-gray-400">
                <p>Documento gerado eletronicamente em ${dataHora}</p>
                <p>${dadosEmpresa.nome_loja}</p>
            </div>

        </div>

        <script>
            function downloadHtml() {
                const htmlContent = document.documentElement.outerHTML;
                const blob = new Blob([htmlContent], { type: 'text/html' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'Comprovante_Venda_A4_${idVenda}.html';
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
            }
        </script>
    </body>
    </html>
    `;

    // Abre em nova janela
    const win = window.open('', '_blank');
    if (win) {
        win.document.write(htmlContent);
        win.document.close();
    } else {
        alert("Permita popups para visualizar o comprovante A4.");
    }
};

export { gerarComprovanteVenda };

// ==========================================
// FUNÇÕES DE COMPATIBILIDADE E LAZY LOADING
// ==========================================

// Gera a imagem do comprovante a partir do iframe ativo sob demanda
async function garantirImagemComprovante() {
    if (window.comprovanteImagem && window.comprovanteImagem.blob) {
        return true;
    }
    
    console.log('[PIX] 🔄 Gerando imagem do comprovante sob demanda...');
    const container = document.getElementById('comprovante-container');
    const iframe = container ? container.querySelector('iframe') : null;
    if (!iframe) {
        console.warn('[PIX] Iframe do comprovante nao encontrado no container.');
        return false;
    }
    
    try {
        if (typeof html2canvas === 'undefined') {
            console.error('[PIX] Biblioteca html2canvas nao esta carregada.');
            alert('Erro: Biblioteca de captura de imagem nao carregada. Por favor, aguarde ou recarregue a pagina.');
            return false;
        }
        
        // Garante que o documento do iframe esteja completamente renderizado e sem corte de scroll
        const iframeWin = iframe.contentWindow;
        const doc = iframe.contentDocument || iframeWin.document;
        const alturaAnterior = iframe.style.height;

        if (iframeWin) iframeWin.scrollTo(0, 0);
        doc.documentElement.scrollTop = 0;
        doc.body.scrollTop = 0;

        const larguraReal = Math.ceil(Math.max(doc.body.scrollWidth, doc.body.offsetWidth, 340));
        const alturaReal = Math.ceil(Math.max(doc.body.scrollHeight, doc.body.offsetHeight)) + 16;

        iframe.style.height = alturaReal + 'px';

        let canvas;
        try {
            canvas = await html2canvas(doc.body, {
                backgroundColor: '#ffffff',
                scale: 2,
                logging: false,
                useCORS: true,
                allowTaint: false,
                x: 0,
                y: 0,
                scrollX: 0,
                scrollY: 0,
                width: larguraReal,
                height: alturaReal,
                windowWidth: larguraReal,
                windowHeight: alturaReal
            });
        } finally {
            iframe.style.height = alturaAnterior || '500px';
        }
        
        return new Promise((resolve) => {
            canvas.toBlob((blob) => {
                if (blob) {
                    const imageUrl = URL.createObjectURL(blob);
                    window.comprovanteImagem = {
                        blob: blob,
                        url: imageUrl,
                        canvas: canvas
                    };
                    console.log('[PIX] ✅ Imagem do comprovante gerada com sucesso.');
                    resolve(true);
                } else {
                    console.error('[PIX] Erro ao gerar blob do canvas.');
                    resolve(false);
                }
            }, 'image/png');
        });
    } catch (e) {
        console.error('[PIX] Erro ao gerar imagem do comprovante:', e);
        return false;
    }
}

// Redefine a ação do botão "Imprimir" estático do modal para usar o fluxo de texto nítido
window.imprimirComprovante = function() {
    console.log('[PIX] 🖨️ Acao disparada pelo botao Imprimir (modal)');
    if (typeof window.imprimirComprovanteTexto === 'function') {
        window.imprimirComprovanteTexto();
    } else {
        alert("Comprovante não disponível para impressão.");
    }
};

// Sobrescreve compartilharWhatsApp para gerar a imagem sob demanda antes de disparar
const originalCompartilharWhatsApp = window.compartilharWhatsApp;
window.compartilharWhatsApp = async function() {
    console.log('[PIX] 💬 Acao disparada pelo botao WhatsApp (modal)');
    
    // Mostra overlay simples de progresso
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.5);z-index:99999;display:flex;flex-direction:column;align-items:center;justify-content:center;color:white;font-family:sans-serif;font-size:16px;font-weight:bold;gap:10px;';
    overlay.innerHTML = `
        <svg class="animate-spin h-8 w-8 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
            <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
            <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg>
        <span>Gerando imagem para o WhatsApp...</span>
    `;
    document.body.appendChild(overlay);
    
    try {
        const ok = await garantirImagemComprovante();
        if (ok && typeof originalCompartilharWhatsApp === 'function') {
            await originalCompartilharWhatsApp();
        } else if (!ok) {
            alert('Não foi possível gerar a imagem para compartilhamento.');
        }
    } finally {
        if (document.body.contains(overlay)) {
            document.body.removeChild(overlay);
        }
    }
};

// Sobrescreve baixarComprovante para gerar a imagem sob demanda antes do download
const originalBaixarComprovante = window.baixarComprovante;
window.baixarComprovante = async function() {
    console.log('[PIX] 📥 Acao disparada pelo botao Baixar (modal)');
    
    // Mostra overlay simples de progresso
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.5);z-index:99999;display:flex;flex-direction:column;align-items:center;justify-content:center;color:white;font-family:sans-serif;font-size:16px;font-weight:bold;gap:10px;';
    overlay.innerHTML = `
        <svg class="animate-spin h-8 w-8 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
            <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
            <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg>
        <span>Preparando download...</span>
    `;
    document.body.appendChild(overlay);
    
    try {
        const ok = await garantirImagemComprovante();
        if (ok && typeof originalBaixarComprovante === 'function') {
            originalBaixarComprovante();
        } else if (!ok) {
            alert('Não foi possível gerar a imagem para download.');
        }
    } finally {
        if (document.body.contains(overlay)) {
            document.body.removeChild(overlay);
        }
    }
};

// Exposição global de funções internas para o index.html
window.gerarTextoComprovante = gerarTextoComprovante;
window.garantirImagemComprovante = garantirImagemComprovante;


