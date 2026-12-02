// order.js - Gerenciamento de pedidos VENDA DIRETA (sem cliente obrigatório)
// VERSÃO MODIFICADA PARA VENDA DIRETA

import { CONFIG, API_ENDPOINTS, GATEWAY_CONFIG } from './config.js';
import { fetchWithAuth } from './api.js';
import { salvarPedidoPendente, getToken } from './storage.js';
import { validarUUID } from './utils.js';
import { getAcrescimo, getDescontoGlobal } from './cart.js';

/**
 * Valida dados do pedido antes de enviar (VENDA DIRETA - cliente opcional)
 */
function validarDadosPedido(dadosPedido, carrinho) {
    console.log('[Order] 📋 Validando dados do pedido (Venda Direta)...', dadosPedido);
    
    if (carrinho.length === 0) {
        throw new Error('Carrinho está vazio');
    }

    // VENDA DIRETA: cliente_id pode ser null
    // Não valida cliente_id aqui

    if (!dadosPedido.forma_pagamento_id) {
        throw new Error('Por favor, selecione a forma de pagamento.');
    }

    // Validações específicas para fluxo interno (quando não usa gateway)
    if (!GATEWAY_CONFIG.habilitado || GATEWAY_CONFIG.gateway === 'nenhum') {

        let numeroParcelas = parseInt(dadosPedido.numero_parcelas, 10) || 1;

        // ✅ Pagamentos múltiplos = divisão de meios, NÃO parcelamento
        if (dadosPedido.pagamentos_multiplos && Array.isArray(dadosPedido.pagamentos_multiplos) && dadosPedido.pagamentos_multiplos.length > 0) {
            console.log('[Order] ℹ️ Pagamento dividido em', dadosPedido.pagamentos_multiplos.length, 'meios - tratando como à vista');
            numeroParcelas = 1;
            dadosPedido.numero_parcelas = 1;
        }
        
        // ✅ VALIDAÇÃO: DINHEIRO e PIX não permitem parcelamento
        // Busca a forma de pagamento para verificar o tipo
        const formaPagamento = dadosPedido.formas_pagamento?.find(f => f.id === dadosPedido.forma_pagamento_id);
        if (formaPagamento && (formaPagamento.tipo === 'DINHEIRO' || formaPagamento.tipo === 'PIX' || formaPagamento.tipo === 'PIX_ESTATICO')) {
            if (numeroParcelas > 1) {
                throw new Error('Forma de pagamento ' + formaPagamento.tipo + ' não permite parcelamento.');
            }
        }
        
        // Validar parcelas apenas quando número de parcelas > 1
        if (numeroParcelas > 1) {
            if (!dadosPedido.data_primeiro_pagamento) {
                throw new Error('Por favor, informe a data do primeiro pagamento para vendas parceladas.');
            }
            
            const intervaloDias = parseInt(dadosPedido.intervalo_dias_parcelas, 10);
            
            if (isNaN(intervaloDias) || intervaloDias < 1) {
                throw new Error('Por favor, informe um intervalo válido entre as parcelas (mínimo 1 dia).');
            }
            
            if (intervaloDias > 365) {
                throw new Error('O intervalo entre parcelas não pode ser maior que 365 dias.');
            }
        }
    }

    console.log('[Order] ✅ Validação concluída com sucesso');
    return true;
}

/**
 * Prepara objeto do pedido para fluxo interno (VENDA DIRETA)
 */
function prepararObjetoPedido(dadosPedido, carrinho) {
    console.log('[Order] 🔧 Preparando objeto do pedido (Venda Direta)...');
    
    // Obtém dados do acréscimo e desconto global do carrinho
    const acrescimo = getAcrescimo();
    const descontoGlobal = getDescontoGlobal();
    
    const valDescGlobal = parseFloat(descontoGlobal.valor || dadosPedido.desconto_global_valor || dadosPedido.desconto_valor || 0) || 0;
    const tipoDescGlobal = (descontoGlobal.tipo || dadosPedido.desconto_global_tipo || dadosPedido.desconto_tipo || 'valor');
    const obsDescGlobal = (descontoGlobal.observacao || dadosPedido.observacao_desconto_global || dadosPedido.observacao_desconto || null);
    
    const pedido = {
        usuario_id: CONFIG.ID_USUARIO_LOJA,
        cliente_id: dadosPedido.cliente_id || null, // VENDA DIRETA: pode ser null
        observacoes: dadosPedido.observacoes || null,
        numero_parcelas: parseInt(dadosPedido.numero_parcelas, 10) || 1,
        forma_pagamento_id: dadosPedido.forma_pagamento_id,
        is_venda_direta: true, // ✅ MARCADOR: Identifica que é venda direta (loja física)
        emitir_fiscal: document.getElementById('emitir-fiscal')?.checked || false, // ✅ NOVO: Flag para NFe
        cpf_consumidor: dadosPedido.cpf_consumidor || null, // CPF do consumidor final (opcional)
        itens: carrinho.map(item => {
            const precoUnitario = (item.em_promocao && parseFloat(item.preco_promocional) > 0)
                ? parseFloat(item.preco_promocional)
                : (parseFloat(item.preco_final) || parseFloat(item.preco_venda_sugerido) || 0);

            return {
                produto_id: item.produto_id || item.id,
                quantidade: item.quantidade,
                preco_unitario: precoUnitario,
                desconto_percentual: item.descontoPercentual || 0,
                desconto_valor: item.descontoValor || 0,
                nome_item_manual: item.nome_item_manual || null,
                unidade_medida: item.unidade_medida || 'un'
            };
        }),
        // Adiciona dados do acréscimo
        acrescimo_valor: parseFloat(acrescimo.valor) || 0,
        acrescimo_tipo: acrescimo.tipo || null,
        observacao_acrescimo: acrescimo.observacao || null,
        // Adiciona dados do desconto global na venda (independente e cumulativo)
        desconto_global_valor: valDescGlobal,
        desconto_global_tipo: tipoDescGlobal,
        observacao_desconto_global: obsDescGlobal,
        desconto_valor: valDescGlobal,
        desconto_tipo: tipoDescGlobal,
        orcamento_id: dadosPedido.orcamento_id || null, // Link para orçamento convertido
        confirmar_imediato: dadosPedido.confirmar_imediato || null,
        pagamentos_multiplos: dadosPedido.pagamentos_multiplos || null
    };

    // Só incluir campos de parcelamento se realmente houver parcelas
    if (pedido.numero_parcelas > 1) {
        if (dadosPedido.data_primeiro_pagamento) {
            pedido.data_primeiro_pagamento = dadosPedido.data_primeiro_pagamento;
        }
        
        if (dadosPedido.intervalo_dias_parcelas) {
            pedido.intervalo_dias_parcelas = parseInt(dadosPedido.intervalo_dias_parcelas, 10);
        }
    }

    // Vendedor opcional (para comissão)
    if (dadosPedido.colaborador_vendedor_id) {
        pedido.colaborador_vendedor_id = dadosPedido.colaborador_vendedor_id;
    }

    console.log('[Order] 📦 Pedido preparado (Venda Direta):', pedido);
    return pedido;
}

/**
 * Tenta enviar o pedido diretamente via fetch (fluxo interno)
 */
async function tentarEnvioDireto(pedido) {
    try {
        console.log('[Order] 🌐 Tentando envio direto (Venda Direta)...');
        console.log('[Order] 📦 Pedido:', JSON.stringify(pedido, null, 2));
        console.log('[Order] 🎯 URL:', API_ENDPOINTS.PEDIDO_CREATE);
        
        const response = await fetchWithAuth(API_ENDPOINTS.PEDIDO_CREATE, {
            method: 'POST',
            body: JSON.stringify(pedido),
            signal: AbortSignal.timeout(10000)
        });

        console.log('[Order] 📡 Status:', response.status, response.statusText);
        
        // Tentar obter resposta como texto primeiro
        const responseText = await response.text();
        console.log('[Order] 📄 Resposta bruta:', responseText);

        if (response.ok) {
            try {
                const resultado = JSON.parse(responseText);
                console.log('[Order] ✅ Venda enviada com sucesso!');
                console.log('[Order] 📄 Resultado:', resultado);
                
                return {
                    sucesso: true,
                    dados: resultado
                };
            } catch (e) {
                console.error('[Order] ⚠️ Resposta OK mas não é JSON válido:', e);
                return {
                    sucesso: true,
                    dados: { message: responseText }
                };
            }
        } else {
            console.error('[Order] ❌ Erro no envio. Status:', response.status);
            console.error('[Order] ❌ Resposta:', responseText);
            
            return {
                sucesso: false,
                status: response.status,
                erro: `Erro ${response.status}: ${responseText}`
            };
        }
    } catch (error) {
        console.error('[Order] ❌ Falha na requisição:', error);
        console.error('[Order] Stack trace:', error.stack);
        
        return {
            sucesso: false,
            erro: error.message,
            offline: error.name === 'TypeError' || error.name === 'TimeoutError'
        };
    }
}

/**
 * Tenta registrar Background Sync
 */
async function registrarSyncPedido() {
    if ('serviceWorker' in navigator && 'SyncManager' in window) {
        try {
            const swReg = await navigator.serviceWorker.ready;
            await swReg.sync.register(CONFIG.SYNC_TAG);
            console.log('[Order] 🔄 Background Sync registrado');
            return true;
        } catch (err) {
            console.error('[Order] ⚠️ Falha ao registrar sync:', err);
            return false;
        }
    }
    console.log('[Order] ℹ️ Background Sync não disponível');
    return false;
}

/**
 * Configura sincronização manual quando voltar online
 */
function configurarSincronizacaoManual() {
    window.addEventListener('online', async () => {
        console.log('[Order] 🌐 Conexão restaurada! Verificando vendas pendentes...');
        
        const { idbKeyval } = await import('./utils.js');
        const { STORAGE_KEYS } = await import('./config.js');
        
        try {
            const pedidosPendentes = await idbKeyval.get(STORAGE_KEYS.PEDIDO_PENDENTE);
            
            if (pedidosPendentes && Array.isArray(pedidosPendentes) && pedidosPendentes.length > 0) {
                console.log(`[Order] 📦 ${pedidosPendentes.length} vendas pendentes encontradas, tentando reenviar...`);
                
                const pedidosRestantes = [...pedidosPendentes];
                let sucessos = 0;

                for (const pedido of pedidosPendentes) {
                    const resultado = await tentarEnvioDireto(pedido);
                    if (resultado.sucesso) {
                        sucessos++;
                        const index = pedidosRestantes.findIndex(p => p.id_local === pedido.id_local);
                        if (index > -1) pedidosRestantes.splice(index, 1);
                    }
                }
                
                if (sucessos > 0) {
                    console.log(`[Order] ✅ ${sucessos} vendas enviadas com sucesso!`);
                    
                    if (pedidosRestantes.length === 0) {
                        await idbKeyval.del(STORAGE_KEYS.PEDIDO_PENDENTE);
                    } else {
                        await idbKeyval.set(STORAGE_KEYS.PEDIDO_PENDENTE, pedidosRestantes);
                    }
                    
                    const msg = sucessos === pedidosPendentes.length 
                        ? 'Todas as vendas offline foram enviadas com sucesso!' 
                        : `${sucessos} vendas offline enviadas. ${pedidosRestantes.length} ainda pendentes.`;

                    if ('Notification' in window && Notification.permission === 'granted') {
                        new Notification('Vendas Enviadas', { body: msg, icon: '/favicon.ico' });
                    } else {
                        alert(msg);
                    }
                    
                    if (sucessos === pedidosPendentes.length) {
                        setTimeout(() => window.location.reload(), 2000);
                    }
                }
            } else {
                console.log('[Order] ℹ️ Nenhuma venda pendente para sincronizar');
            }
        } catch (error) {
            console.error('[Order] ❌ Erro ao verificar vendas pendentes:', error);
        }
    });
    
    console.log('[Order] 👂 Listener de reconexão configurado');
}

// Configurar listener automaticamente
configurarSincronizacaoManual();

/**
 * FUNÇÃO PRINCIPAL: Finalizar Pedido (VENDA DIRETA)
 * VENDA DIRETA: Pode usar gateway externo (Mercado Pago/Asaas) ou fluxo interno
 */
let _finalizarPedidoEmAndamento = 0;

export async function finalizarPedido(dadosPedido, carrinho) {
    // Guarda anti-recursão: no máximo 2 níveis (pedido principal + pré-registro do gateway)
    if (_finalizarPedidoEmAndamento >= 2) {
        console.error('[Order] 🛑 Recursão detectada em finalizarPedido. Abortando para evitar travamento.');
        throw new Error('Falha interna ao finalizar a venda (chamada repetida). Recarregue a página e tente novamente.');
    }
    _finalizarPedidoEmAndamento++;
    try {
        return await _finalizarPedidoInterno(dadosPedido, carrinho);
    } finally {
        _finalizarPedidoEmAndamento--;
    }
}

async function _finalizarPedidoInterno(dadosPedido, carrinho) {
    try {
        // 1️⃣ VALIDAR DADOS
        validarDadosPedido(dadosPedido, carrinho);
        
        console.log('[Order] 🚀 Iniciando finalização da venda direta...');
        console.log('[Order] 🏪 Loja (usuario_id):', CONFIG.ID_USUARIO_LOJA);
        console.log('[Order] 👤 Vendedor:', dadosPedido.colaborador_vendedor_id || 'Não informado (sem comissão)');
        
        // 2️⃣ VERIFICAR SE DEVE USAR GATEWAY
        const formaPagamentoSelecionada = window.formasPagamento?.find(fp => fp.id === dadosPedido.forma_pagamento_id);
        const tipoFormaPagamento = dadosPedido.tipo_pagamento_selecionado || formaPagamentoSelecionada?.tipo || '';
        const usaFluxoInterno = tipoFormaPagamento === 'PIX_ESTATICO' || tipoFormaPagamento === 'PAGAR_AO_ENTREGADOR' || tipoFormaPagamento === 'DINHEIRO';
        
        // Obter GATEWAY_CONFIG do window (carregado pelo app.js)
        const gatewayConfig = window.GATEWAY_CONFIG || { habilitado: false, gateway: 'nenhum' };
        
        // Se gateway está habilitado E não é chamada interna de pré-registro E a forma de pagamento requer gateway
        if (!dadosPedido._ignorarGateway && gatewayConfig.habilitado && !usaFluxoInterno && (tipoFormaPagamento === 'MERCADOPAGO' || tipoFormaPagamento === 'PIX' || tipoFormaPagamento === 'PIX_MERCADOPAGO' || tipoFormaPagamento === 'MP_POINT' || tipoFormaPagamento === 'MP_WALLET' || tipoFormaPagamento === 'CARTEIRA_DIGITAL')) {
            console.log('[Order] 🔵 Usando gateway externo:', gatewayConfig.gateway);
            
            // Buscar dados do cliente ou usar padrão Balcão para venda direta
            let cliente = {
                nome: dadosPedido.cliente_nome || 'Cliente',
                sobrenome: 'Balcão',
                email: 'cliente@pdv.com',
                telefone: dadosPedido.cliente_telefone || '',
                cpf_cnpj: dadosPedido.cpf_consumidor || ''
            };

            if (dadosPedido.cliente_id) {
                try {
                    const { buscarClientePorId } = await import('./customer.js');
                    const cliEncontrado = await buscarClientePorId(dadosPedido.cliente_id);
                    if (cliEncontrado) {
                        cliente = cliEncontrado;
                    }
                } catch (error) {
                    console.warn('[Order] ⚠️ Falha ao buscar dados do cliente, usando dados balcão:', error);
                }
            }
            
            // Processar via gateway
            const { processarPagamento } = await import('./gateway-pagamento.js');
            return await processarPagamento(dadosPedido, carrinho, cliente);
        }
        
        // VENDA DIRETA: Usa fluxo interno (sem gateway)
        console.log('[Order] 🟢 Usando fluxo interno (Venda Direta)');
        
        const pedido = prepararObjetoPedido(dadosPedido, carrinho);
        
        // Verificar se está online
        const estaOnline = navigator.onLine;
        console.log('[Order] 📶 Status da conexão:', estaOnline ? 'ONLINE' : 'OFFLINE');
        
        if (!estaOnline) {
            // OFFLINE: Salvar localmente
            console.log('[Order] 🔴 Offline detectado, salvando localmente...');
            
            const salvou = await salvarPedidoPendente(pedido);
            if (!salvou) {
                throw new Error('Erro ao salvar venda localmente');
            }
            
            await registrarSyncPedido();
            
            return {
                sucesso: true,
                offline: true,
                mensagem: 'Você está offline. A venda foi salva localmente e será enviada automaticamente quando a conexão for restaurada.'
            };
        }
        
        // ONLINE: Tentar envio direto
        const resultadoDireto = await tentarEnvioDireto(pedido);
        
        if (resultadoDireto.sucesso) {
            // ✅ Enviado com sucesso!
            console.log('[Order] 🎉 Venda finalizada com sucesso via envio direto');
            
            return {
                sucesso: true,
                dados: resultadoDireto.dados, 
                mensagem: `Venda realizada com sucesso!\n\nNúmero: ${resultadoDireto.dados?.id || resultadoDireto.dados?.venda?.id || 'N/A'}\nValor Total: R$ ${resultadoDireto.dados?.valor_total || resultadoDireto.dados?.venda?.valor_total || '0.00'}`
            };
        }
        
        // Se houve erro de servidor (4xx ou 5xx) que não seja timeout/rede, não salvamos offline
        if (resultadoDireto.status && resultadoDireto.status >= 400 && resultadoDireto.status < 600) {
            console.error('[Order] ❌ Erro permanente do servidor detectado:', resultadoDireto.status);
            throw new Error(resultadoDireto.erro || `Erro do servidor (${resultadoDireto.status}). Verifique os dados e tente novamente.`);
        }

        // Envio falhou por motivo de rede/conexão - salvar localmente
        console.warn('[Order] ⚠️ Falha de conexão detectada, salvando para sincronização...');
        
        const salvou = await salvarPedidoPendente(pedido);
        if (!salvou) {
            throw new Error('Erro ao salvar venda localmente');
        }
        
        console.log('[Order] 💾 Venda salva localmente');
        
        const syncRegistrado = await registrarSyncPedido();
        
        return {
            sucesso: true,
            offline: true,
            mensagem: syncRegistrado 
                ? 'Conexão instável. Venda salva localmente e será enviada automaticamente assim que a conexão melhorar.'
                : 'Venda salva localmente. Será enviada automaticamente quando a conexão for restaurada. Mantenha esta aba aberta.'
        };
        
    } catch (error) {
        console.error('[Order] ❌ Erro ao finalizar venda:', error);
        console.error('[Order] Stack trace:', error.stack);
        throw error;
    }
}

/**
 * Cancela um pedido (se necessário)
 */
export async function cancelarPedido(pedidoId) {
    try {
        const response = await fetchWithAuth(`${API_ENDPOINTS.PEDIDO}/${pedidoId}`, {
            method: 'DELETE',
            headers: {
                'Content-Type': 'application/json'
            }
        });
        
        if (!response.ok) {
            throw new Error('Erro ao cancelar pedido');
        }
        
        return await response.json();
    } catch (error) {
        console.error('[Order] Erro ao cancelar pedido:', error);
        throw error;
    }
}

