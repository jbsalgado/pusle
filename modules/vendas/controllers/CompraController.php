<?php

namespace app\modules\vendas\controllers;

use Yii;
use app\modules\vendas\models\Compra;
use app\modules\vendas\models\ItemCompra;
use app\modules\vendas\models\Fornecedor;
use app\modules\vendas\models\Produto;
use app\modules\vendas\models\Categoria;
use app\modules\vendas\models\DadosFinanceiros;
use app\modules\vendas\helpers\PricingHelper;
use yii\data\ActiveDataProvider;
use yii\web\Controller;
use yii\web\NotFoundHttpException;
use yii\filters\VerbFilter;
use yii\filters\AccessControl;
use yii\db\Transaction;
use yii\db\Expression;
use app\modules\evolution\services\EvolutionService;
use kartik\mpdf\Pdf;

/**
 * CompraController implementa as ações CRUD para o model Compra.
 */
class CompraController extends Controller
{
    /**
     * {@inheritdoc}
     */
    public function behaviors()
    {
        return [
            'access' => [
                'class' => AccessControl::class,
                'rules' => [
                    [
                        'allow' => true,
                        'roles' => ['@'],
                    ],
                ],
            ],
            'verbs' => [
                'class' => VerbFilter::class,
                'actions' => [
                    'delete' => ['POST'],
                    'concluir' => ['POST'],
                    'cancelar' => ['POST'],
                    'enviar-whatsapp' => ['POST'],
                ],
            ],
        ];
    }

    /**
     * Lista todas as Compras com filtros e paginação.
     * @return string
     */
    public function actionIndex()
    {
        $query = Compra::find()
            ->where(['usuario_id' => \app\components\TenantHelper::getId()])
            ->with(['fornecedor', 'itens.produto']);

        // Filtros
        $fornecedorId = Yii::$app->request->get('fornecedor_id');
        $status = Yii::$app->request->get('status');
        $dataInicio = Yii::$app->request->get('data_inicio');
        $dataFim = Yii::$app->request->get('data_fim');

        if ($fornecedorId) {
            $query->andWhere(['fornecedor_id' => $fornecedorId]);
        }

        if ($status) {
            $query->andWhere(['status_compra' => $status]);
        }

        if ($dataInicio) {
            $query->andWhere(['>=', 'data_compra', $dataInicio]);
        }

        if ($dataFim) {
            $query->andWhere(['<=', 'data_compra', $dataFim]);
        }

        $dataProvider = new ActiveDataProvider([
            'query' => $query,
            'pagination' => [
                'pageSize' => 20,
            ],
            'sort' => [
                'defaultOrder' => [
                    'data_compra' => SORT_DESC,
                ]
            ],
        ]);

        $fornecedores = Fornecedor::getListaDropdownArray(Yii::$app->user->id);

        return $this->render('index', [
            'dataProvider' => $dataProvider,
            'fornecedores' => $fornecedores,
        ]);
    }

    /**
     * Exibe um único modelo Compra.
     * @param string $id
     * @return string
     * @throws NotFoundHttpException se o modelo não for encontrado
     */
    public function actionView($id)
    {
        return $this->render('view', [
            'model' => $this->findModel($id),
        ]);
    }

    /**
     * Cria um novo modelo Compra.
     * Se a criação for bem-sucedida, o navegador será redirecionado para a página 'view'.
     * @return string|\yii\web\Response
     */
    public function actionCreate()
    {
        $model = new Compra();
        $model->usuario_id = \app\components\TenantHelper::getId();
        $model->data_compra = date('Y-m-d');
        $model->status_compra = Compra::STATUS_PENDENTE;
        $model->valor_total = 0;
        $model->valor_frete = 0;
        $model->valor_desconto = 0;
        $model->num_parcelas = 1;
        $model->intervalo_parcelas = 30;

        $itens = [];
        $post = Yii::$app->request->post();

        // Se houver POST de itens, pré-carrega para a variável $itens para manter na tela em caso de erro de validação
        if (isset($post['ItemCompra']) && is_array($post['ItemCompra'])) {
            foreach ($post['ItemCompra'] as $itemData) {
                $item = new ItemCompra();
                $item->load(['ItemCompra' => $itemData]);
                
                // Passa as propriedades extras temporárias usadas no form
                $item->nome_produto_temp = $itemData['nome_produto_temp'] ?? '';
                $item->codigo_referencia_temp = $itemData['codigo_referencia_temp'] ?? '';
                $item->codigo_barras = $itemData['codigo_barras'] ?? '';
                $item->marca = $itemData['marca'] ?? '';
                $item->ncm = $itemData['ncm'] ?? '';
                $item->cfop = $itemData['cfop'] ?? '';
                $item->valor_desconto = isset($itemData['valor_desconto']) ? ItemCompra::parseDecimal($itemData['valor_desconto']) : 0;
                $item->valor_frete = isset($itemData['valor_frete']) ? ItemCompra::parseDecimal($itemData['valor_frete']) : 0;
                $item->valor_seguro = isset($itemData['valor_seguro']) ? ItemCompra::parseDecimal($itemData['valor_seguro']) : 0;
                $item->valor_outras_despesas = isset($itemData['valor_outras_despesas']) ? ItemCompra::parseDecimal($itemData['valor_outras_despesas']) : 0;
                $item->valor_ipi = isset($itemData['valor_ipi']) ? ItemCompra::parseDecimal($itemData['valor_ipi']) : 0;
                $item->valor_icms_st = isset($itemData['valor_icms_st']) ? ItemCompra::parseDecimal($itemData['valor_icms_st']) : 0;
                $item->custo_unitario_real = isset($itemData['custo_unitario_real']) ? ItemCompra::parseDecimal($itemData['custo_unitario_real']) : 0;
                $item->preco_venda_sugerido_temp = isset($itemData['preco_venda_sugerido_temp']) && $itemData['preco_venda_sugerido_temp'] !== '' ? ItemCompra::parseDecimal($itemData['preco_venda_sugerido_temp']) : null;
                $item->estoque_minimo_temp = isset($itemData['estoque_minimo_temp']) && $itemData['estoque_minimo_temp'] !== '' ? (float)$itemData['estoque_minimo_temp'] : null;
                $item->ponto_corte_temp = isset($itemData['ponto_corte_temp']) && $itemData['ponto_corte_temp'] !== '' ? (float)$itemData['ponto_corte_temp'] : null;
                $item->estoque_maximo_temp = isset($itemData['estoque_maximo_temp']) && $itemData['estoque_maximo_temp'] !== '' ? (float)$itemData['estoque_maximo_temp'] : null;
                $item->venda_fracionada_temp = isset($itemData['venda_fracionada_temp']) ? (bool)$itemData['venda_fracionada_temp'] : false;
                $item->unidade_medida_temp = !empty($itemData['unidade_medida_temp']) ? strtoupper(trim($itemData['unidade_medida_temp'])) : 'UN';
                $item->categoria_id = isset($itemData['categoria_id']) && $itemData['categoria_id'] !== '' ? $itemData['categoria_id'] : null;

                $itens[] = $item;
            }
        }

        if ($model->load($post)) {
            $transaction = Yii::$app->db->beginTransaction();
            try {
                if ($model->save()) {
                    // Processa itens
                    if (isset($post['ItemCompra']) && is_array($post['ItemCompra'])) {
                        foreach ($post['ItemCompra'] as $itemData) {
                            $item = new ItemCompra();
                            $item->compra_id = $model->id;
                            $item->load(['ItemCompra' => $itemData]);

                            $precoUnitario = ItemCompra::parseDecimal($item->preco_unitario ?? 0);
                            $item->preco_unitario = $precoUnitario;
                            $item->marca = !empty($itemData['marca']) ? trim($itemData['marca']) : null;
                            $item->ncm = !empty($itemData['ncm']) ? trim($itemData['ncm']) : null;
                            $item->cfop = !empty($itemData['cfop']) ? trim($itemData['cfop']) : null;
                            $item->valor_desconto = isset($itemData['valor_desconto']) ? ItemCompra::parseDecimal($itemData['valor_desconto']) : 0;
                            $item->valor_frete = isset($itemData['valor_frete']) ? ItemCompra::parseDecimal($itemData['valor_frete']) : 0;
                            $item->valor_seguro = isset($itemData['valor_seguro']) ? ItemCompra::parseDecimal($itemData['valor_seguro']) : 0;
                            $item->valor_outras_despesas = isset($itemData['valor_outras_despesas']) ? ItemCompra::parseDecimal($itemData['valor_outras_despesas']) : 0;
                            $item->valor_ipi = isset($itemData['valor_ipi']) ? ItemCompra::parseDecimal($itemData['valor_ipi']) : 0;
                            $item->valor_icms_st = isset($itemData['valor_icms_st']) ? ItemCompra::parseDecimal($itemData['valor_icms_st']) : 0;
                            $item->custo_unitario_real = isset($itemData['custo_unitario_real']) ? ItemCompra::parseDecimal($itemData['custo_unitario_real']) : 0;
                            $item->calcularCustoUnitarioReal();

                            // Se produto_id vier vazio (não selecionado no preview), tenta identificar novamente antes de criar Novo
                            if (empty($item->produto_id)) {
                                $codigoRef = !empty($itemData['codigo_referencia_temp']) ? trim($itemData['codigo_referencia_temp']) : null;
                                $nomeProd = !empty($itemData['nome_produto_temp']) ? trim($itemData['nome_produto_temp']) : null;

                                if ($codigoRef || $nomeProd) {
                                    $produtoDb = Produto::find()
                                        ->where(['usuario_id' => \app\components\TenantHelper::getId()])
                                        ->andFilterWhere(['OR', ['codigo_referencia' => $codigoRef], ['nome' => $nomeProd]])
                                        ->one();

                                    if ($produtoDb) {
                                        $item->produto_id = $produtoDb->id;
                                    }
                                }
                            }

                            if (!empty($item->produto_id)) {
                                $this->sincronizarProdutoExistenteCompra($item, $itemData);
                            }

                            // Só tenta auto-cadastro se CONTINUAR vazio e houver dados temp
                            if (empty($item->produto_id) && !empty($itemData['nome_produto_temp'])) {
                                $novoProduto = new Produto();
                                $novoProduto->usuario_id = \app\components\TenantHelper::getId();
                                $novoProduto->nome = $itemData['nome_produto_temp'];
                                $novoProduto->categoria_id = !empty($itemData['categoria_id'])
                                    ? $itemData['categoria_id']
                                    : $this->obterCategoriaPadraoTenant(\app\components\TenantHelper::getId());
                                $novoProduto->codigo_barras = !empty($itemData['codigo_barras']) ? $itemData['codigo_barras'] : null;
                                $novoProduto->marca = !empty($itemData['marca']) ? trim($itemData['marca']) : null;
                                $novoProduto->ncm = !empty($itemData['ncm']) ? trim($itemData['ncm']) : null;
                                $novoProduto->codigo_referencia = !empty($itemData['codigo_referencia_temp']) ? trim($itemData['codigo_referencia_temp']) : null;
                                $custoFinal = $item->custo_unitario_real > 0 ? $item->custo_unitario_real : $precoUnitario;
                                $novoProduto->preco_custo = $custoFinal;
                                $novoProduto->preco_venda_sugerido = !empty($itemData['preco_venda_sugerido_temp']) 
                                    ? ItemCompra::parseDecimal($itemData['preco_venda_sugerido_temp']) 
                                    : round($custoFinal * 1.5, 2);
                                $novoProduto->estoque_minimo = !empty($itemData['estoque_minimo_temp']) ? ItemCompra::parseDecimal($itemData['estoque_minimo_temp']) : 0;
                                $novoProduto->estoque_maximo = !empty($itemData['estoque_maximo_temp']) ? ItemCompra::parseDecimal($itemData['estoque_maximo_temp']) : null;
                                $novoProduto->ponto_corte = !empty($itemData['ponto_corte_temp']) ? ItemCompra::parseDecimal($itemData['ponto_corte_temp']) : 0;
                                $novoProduto->venda_fracionada = !empty($itemData['venda_fracionada_temp']) ? (bool)$itemData['venda_fracionada_temp'] : false;
                                $novoProduto->unidade_medida = !empty($itemData['unidade_medida_temp']) ? strtoupper(trim($itemData['unidade_medida_temp'])) : 'UN';
                                $novoProduto->estoque_atual = 0;
                                $novoProduto->ativo = true;

                                if ($novoProduto->save()) {
                                    $item->produto_id = $novoProduto->id;
                                } else {
                                    throw new \Exception('Erro ao auto-cadastrar produto "' . $itemData['nome_produto_temp'] . '": ' . json_encode($novoProduto->errors));
                                }
                            }

                            if (!$item->save()) {
                                throw new \Exception('Erro ao salvar item: ' . json_encode($item->errors));
                            }
                        }
                    }

                    // Recalcula valor total
                    $model->recalcularValorTotal();
                    $parcelasManuais = isset($post['ParcelasManuais']) ? $post['ParcelasManuais'] : [];
                    if (!empty($parcelasManuais)) {
                        usort($parcelasManuais, function($a, $b) {
                            return strcmp($a['data_vencimento'], $b['data_vencimento']);
                        });
                        $model->num_parcelas = count($parcelasManuais);
                        $model->data_vencimento = $parcelasManuais[0]['data_vencimento'];
                    }
                    $model->save(false);

                    // NOVO: Gera contas a pagar automaticamente
                    $resultadoContas = $model->gerarContasPagar(false, $parcelasManuais);
                    if ($resultadoContas['success']) {
                        Yii::$app->session->setFlash('success', sprintf(
                            'Compra cadastrada com sucesso! %d conta(s) a pagar gerada(s) automaticamente.',
                            $resultadoContas['contas_criadas']
                        ));
                    } else {
                        Yii::$app->session->setFlash('warning', sprintf(
                            'Compra cadastrada, mas houve erro ao gerar contas a pagar: %s',
                            $resultadoContas['message'] ?? 'Erro desconhecido'
                        ));
                    }

                    $transaction->commit();
                    return $this->redirect(['view', 'id' => $model->id]);
                } else {
                    // Se o save falhou, exibe erros de validação
                    $transaction->rollBack();
                    $erros = [];
                    foreach ($model->errors as $attribute => $messages) {
                        $erros[] = $model->getAttributeLabel($attribute) . ': ' . implode(', ', $messages);
                    }
                    Yii::$app->session->setFlash('error', 'Erro ao salvar compra: ' . implode(' | ', $erros));
                }
            } catch (\Exception $e) {
                $transaction->rollBack();
                $model->isNewRecord = true;
                $model->id = null; // Reseta ID para que seja gerado um novo UUID no beforeSave e evitar conflitos
                Yii::$app->session->setFlash('error', 'Erro ao salvar compra: ' . $e->getMessage());
            }
        }

        $contasPagar = [];
        if (isset($post['ParcelasManuais']) && is_array($post['ParcelasManuais'])) {
            foreach ($post['ParcelasManuais'] as $pData) {
                $conta = new \app\modules\contas_pagar\models\ContaPagar();
                
                // Converte formato BRL se necessário
                $val = $pData['valor'];
                if (is_string($val) && strpos($val, ',') !== false) {
                    $val = str_replace(',', '.', str_replace('.', '', $val));
                }
                $conta->valor = (float)$val;
                $conta->data_vencimento = $pData['data_vencimento'];
                $contasPagar[] = $conta;
            }
        }

        $tenantId = \app\components\TenantHelper::getId();
        $fornecedores = Fornecedor::getListaDropdownArray($tenantId);
        $categorias = Categoria::getListaDropdown($tenantId);
        $produtos = Produto::find()
            ->where(['usuario_id' => $tenantId, 'ativo' => true])
            ->orderBy('nome')
            ->all();

        return $this->render('create', [
            'model' => $model,
            'itens' => $itens,
            'fornecedores' => $fornecedores,
            'categorias' => $categorias,
            'produtos' => $produtos,
            'contasPagar' => $contasPagar,
        ]);
    }

    /**
     * Atualiza um modelo Compra existente.
     * @param string $id
     * @return string|\yii\web\Response
     * @throws NotFoundHttpException se o modelo não for encontrado
     */
    public function actionUpdate($id)
    {
        $model = $this->findModel($id);

        // Não permite editar compras concluídas ou canceladas
        if ($model->status_compra === Compra::STATUS_CONCLUIDA) {
            Yii::$app->session->setFlash('error', 'Não é possível editar uma compra concluída. O estoque já foi atualizado.');
            return $this->redirect(['view', 'id' => $model->id]);
        }

        if ($model->status_compra === Compra::STATUS_CANCELADA) {
            Yii::$app->session->setFlash('error', 'Não é possível editar uma compra cancelada.');
            return $this->redirect(['view', 'id' => $model->id]);
        }

        $post = Yii::$app->request->post();
        $itens = [];

        // Se houver POST de itens, pré-carrega para a variável $itens para manter na tela em caso de erro de validação
        if (isset($post['ItemCompra']) && is_array($post['ItemCompra'])) {
            foreach ($post['ItemCompra'] as $itemData) {
                $item = new ItemCompra();
                $item->load(['ItemCompra' => $itemData]);

                // Passa as propriedades extras temporárias usadas no form
                $item->nome_produto_temp = $itemData['nome_produto_temp'] ?? '';
                $item->codigo_referencia_temp = $itemData['codigo_referencia_temp'] ?? '';
                $item->codigo_barras = $itemData['codigo_barras'] ?? '';
                $item->marca = $itemData['marca'] ?? '';
                $item->ncm = $itemData['ncm'] ?? '';
                $item->cfop = $itemData['cfop'] ?? '';
                $item->valor_desconto = isset($itemData['valor_desconto']) ? ItemCompra::parseDecimal($itemData['valor_desconto']) : 0;
                $item->valor_frete = isset($itemData['valor_frete']) ? ItemCompra::parseDecimal($itemData['valor_frete']) : 0;
                $item->valor_seguro = isset($itemData['valor_seguro']) ? ItemCompra::parseDecimal($itemData['valor_seguro']) : 0;
                $item->valor_outras_despesas = isset($itemData['valor_outras_despesas']) ? ItemCompra::parseDecimal($itemData['valor_outras_despesas']) : 0;
                $item->valor_ipi = isset($itemData['valor_ipi']) ? ItemCompra::parseDecimal($itemData['valor_ipi']) : 0;
                $item->valor_icms_st = isset($itemData['valor_icms_st']) ? ItemCompra::parseDecimal($itemData['valor_icms_st']) : 0;
                $item->custo_unitario_real = isset($itemData['custo_unitario_real']) ? ItemCompra::parseDecimal($itemData['custo_unitario_real']) : 0;
                $item->preco_venda_sugerido_temp = isset($itemData['preco_venda_sugerido_temp']) && $itemData['preco_venda_sugerido_temp'] !== '' ? ItemCompra::parseDecimal($itemData['preco_venda_sugerido_temp']) : null;
                $item->estoque_minimo_temp = isset($itemData['estoque_minimo_temp']) && $itemData['estoque_minimo_temp'] !== '' ? (float)$itemData['estoque_minimo_temp'] : null;
                $item->ponto_corte_temp = isset($itemData['ponto_corte_temp']) && $itemData['ponto_corte_temp'] !== '' ? (float)$itemData['ponto_corte_temp'] : null;
                $item->estoque_maximo_temp = isset($itemData['estoque_maximo_temp']) && $itemData['estoque_maximo_temp'] !== '' ? (float)$itemData['estoque_maximo_temp'] : null;
                $item->venda_fracionada_temp = isset($itemData['venda_fracionada_temp']) ? (bool)$itemData['venda_fracionada_temp'] : false;
                $item->unidade_medida_temp = !empty($itemData['unidade_medida_temp']) ? strtoupper(trim($itemData['unidade_medida_temp'])) : 'UN';
                $item->categoria_id = isset($itemData['categoria_id']) && $itemData['categoria_id'] !== '' ? $itemData['categoria_id'] : null;

                $itens[] = $item;
            }
        }

        if ($model->load($post)) {
            $transaction = Yii::$app->db->beginTransaction();
            try {
                if ($model->save()) {
                    // Remove itens antigos
                    ItemCompra::deleteAll(['compra_id' => $model->id]);

                    // Adiciona novos itens
                    if (isset($post['ItemCompra']) && is_array($post['ItemCompra'])) {
                        foreach ($post['ItemCompra'] as $itemData) {
                            $item = new ItemCompra();
                            $item->compra_id = $model->id;
                            $item->load(['ItemCompra' => $itemData]);

                            $precoUnitario = ItemCompra::parseDecimal($item->preco_unitario ?? 0);
                            $item->preco_unitario = $precoUnitario;
                            $item->marca = !empty($itemData['marca']) ? trim($itemData['marca']) : null;
                            $item->ncm = !empty($itemData['ncm']) ? trim($itemData['ncm']) : null;
                            $item->cfop = !empty($itemData['cfop']) ? trim($itemData['cfop']) : null;
                            $item->valor_desconto = isset($itemData['valor_desconto']) ? ItemCompra::parseDecimal($itemData['valor_desconto']) : 0;
                            $item->valor_frete = isset($itemData['valor_frete']) ? ItemCompra::parseDecimal($itemData['valor_frete']) : 0;
                            $item->valor_seguro = isset($itemData['valor_seguro']) ? ItemCompra::parseDecimal($itemData['valor_seguro']) : 0;
                            $item->valor_outras_despesas = isset($itemData['valor_outras_despesas']) ? ItemCompra::parseDecimal($itemData['valor_outras_despesas']) : 0;
                            $item->valor_ipi = isset($itemData['valor_ipi']) ? ItemCompra::parseDecimal($itemData['valor_ipi']) : 0;
                            $item->valor_icms_st = isset($itemData['valor_icms_st']) ? ItemCompra::parseDecimal($itemData['valor_icms_st']) : 0;
                            $item->custo_unitario_real = isset($itemData['custo_unitario_real']) ? ItemCompra::parseDecimal($itemData['custo_unitario_real']) : 0;
                            $item->calcularCustoUnitarioReal();

                            // Se produto_id vier vazio (não selecionado no preview), tenta identificar novamente antes de criar Novo
                            if (empty($item->produto_id)) {
                                $codigoRef = !empty($itemData['codigo_referencia_temp']) ? trim($itemData['codigo_referencia_temp']) : null;
                                $nomeProd = !empty($itemData['nome_produto_temp']) ? trim($itemData['nome_produto_temp']) : null;

                                if ($codigoRef || $nomeProd) {
                                    $produtoDb = Produto::find()
                                        ->where(['usuario_id' => \app\components\TenantHelper::getId()])
                                        ->andFilterWhere(['OR', ['codigo_referencia' => $codigoRef], ['nome' => $nomeProd]])
                                        ->one();

                                    if ($produtoDb) {
                                        $item->produto_id = $produtoDb->id;
                                    }
                                }
                            }

                            if (!empty($item->produto_id)) {
                                $this->sincronizarProdutoExistenteCompra($item, $itemData);
                            }

                            // NOVO: Auto-cadastro de produto se não existir
                            if (empty($item->produto_id) && !empty($itemData['nome_produto_temp'])) {
                                $novoProduto = new Produto();
                                $novoProduto->usuario_id = \app\components\TenantHelper::getId();
                                $novoProduto->nome = $itemData['nome_produto_temp'];
                                $novoProduto->categoria_id = !empty($itemData['categoria_id'])
                                    ? $itemData['categoria_id']
                                    : $this->obterCategoriaPadraoTenant(\app\components\TenantHelper::getId());
                                $novoProduto->codigo_barras = !empty($itemData['codigo_barras']) ? $itemData['codigo_barras'] : null;
                                $novoProduto->marca = !empty($itemData['marca']) ? trim($itemData['marca']) : null;
                                $novoProduto->ncm = !empty($itemData['ncm']) ? trim($itemData['ncm']) : null;
                                $novoProduto->codigo_referencia = !empty($itemData['codigo_referencia_temp']) ? trim($itemData['codigo_referencia_temp']) : null;
                                $custoFinal = $item->custo_unitario_real > 0 ? $item->custo_unitario_real : $precoUnitario;
                                $novoProduto->preco_custo = $custoFinal;
                                $novoProduto->preco_venda_sugerido = !empty($itemData['preco_venda_sugerido_temp']) 
                                    ? ItemCompra::parseDecimal($itemData['preco_venda_sugerido_temp']) 
                                    : round($custoFinal * 1.5, 2);
                                $novoProduto->estoque_minimo = !empty($itemData['estoque_minimo_temp']) ? ItemCompra::parseDecimal($itemData['estoque_minimo_temp']) : 0;
                                $novoProduto->estoque_maximo = !empty($itemData['estoque_maximo_temp']) ? ItemCompra::parseDecimal($itemData['estoque_maximo_temp']) : null;
                                $novoProduto->ponto_corte = !empty($itemData['ponto_corte_temp']) ? ItemCompra::parseDecimal($itemData['ponto_corte_temp']) : 0;
                                $novoProduto->venda_fracionada = !empty($itemData['venda_fracionada_temp']) ? (bool)$itemData['venda_fracionada_temp'] : false;
                                $novoProduto->unidade_medida = !empty($itemData['unidade_medida_temp']) ? strtoupper(trim($itemData['unidade_medida_temp'])) : 'UN';
                                $novoProduto->estoque_atual = 0; // Acrescido ao concluir a nota
                                $novoProduto->ativo = true;

                                if ($novoProduto->save()) {
                                    $item->produto_id = $novoProduto->id;
                                } else {
                                    throw new \Exception('Erro ao auto-cadastrar produto "' . $itemData['nome_produto_temp'] . '": ' . json_encode($novoProduto->errors));
                                }
                            }

                            if (!$item->save()) {
                                throw new \Exception('Erro ao salvar item: ' . json_encode($item->errors));
                            }
                        }
                    }

                    // Recalcula valor total
                    $model->recalcularValorTotal();
                    $parcelasManuais = isset($post['ParcelasManuais']) ? $post['ParcelasManuais'] : [];
                    if (!empty($parcelasManuais)) {
                        usort($parcelasManuais, function($a, $b) {
                            return strcmp($a['data_vencimento'], $b['data_vencimento']);
                        });
                        $model->num_parcelas = count($parcelasManuais);
                        $model->data_vencimento = $parcelasManuais[0]['data_vencimento'];
                    }
                    $model->save(false);

                    // Regenera contas a pagar se a compra for PENDENTE
                    if ($model->status_compra === Compra::STATUS_PENDENTE) {
                        $resultadoContas = $model->gerarContasPagar(true, $parcelasManuais); // true = regenerar
                        if (!$resultadoContas['success']) {
                            throw new \Exception('Erro ao atualizar contas a pagar: ' . ($resultadoContas['message'] ?? 'Erro desconhecido'));
                        }
                    }

                    $transaction->commit();
                    Yii::$app->session->setFlash('success', 'Compra atualizada com sucesso!');
                    return $this->redirect(['view', 'id' => $model->id]);
                }
            } catch (\Exception $e) {
                $transaction->rollBack();
                Yii::$app->session->setFlash('error', 'Erro ao atualizar compra: ' . $e->getMessage());
            }
        }

        // Se não for POST (carregamento inicial), busca os itens salvos no banco
        if (empty($post)) {
            $itens = $model->itens;
        }

        $contasPagar = [];
        if (isset($post['ParcelasManuais']) && is_array($post['ParcelasManuais'])) {
            foreach ($post['ParcelasManuais'] as $pData) {
                $conta = new \app\modules\contas_pagar\models\ContaPagar();
                
                // Converte formato BRL se necessário
                $val = $pData['valor'];
                if (is_string($val) && strpos($val, ',') !== false) {
                    $val = str_replace(',', '.', str_replace('.', '', $val));
                }
                $conta->valor = (float)$val;
                $conta->data_vencimento = $pData['data_vencimento'];
                $contasPagar[] = $conta;
            }
        } else {
            $contasPagar = \app\modules\contas_pagar\models\ContaPagar::find()
                ->where(['compra_id' => $model->id])
                ->orderBy('data_vencimento')
                ->all();
        }

        $fornecedores = Fornecedor::getListaDropdownArray(Yii::$app->user->id);
        $categorias = Categoria::getListaDropdown();
        $produtos = Produto::find()
            ->where(['usuario_id' => \app\components\TenantHelper::getId(), 'ativo' => true])
            ->orderBy('nome')
            ->all();

        return $this->render('update', [
            'model' => $model,
            'itens' => $itens,
            'fornecedores' => $fornecedores,
            'categorias' => $categorias,
            'produtos' => $produtos,
            'contasPagar' => $contasPagar,
        ]);
    }

    /**
     * Conclui uma compra (atualiza estoque)
     * IMPORTANTE: O estoque só é atualizado quando a compra é concluída explicitamente
     * @param string $id
     * @return \yii\web\Response
     * @throws NotFoundHttpException se o modelo não for encontrado
     */
    public function actionConcluir($id)
    {
        $model = $this->findModel($id);

        if ($model->status_compra === Compra::STATUS_CONCLUIDA) {
            Yii::$app->session->setFlash('warning', 'Esta compra já está concluída.');
            return $this->redirect(['view', 'id' => $model->id]);
        }

        if (empty($model->itens)) {
            Yii::$app->session->setFlash('error', 'Não é possível concluir uma compra sem itens.');
            return $this->redirect(['view', 'id' => $model->id]);
        }

        $transaction = Yii::$app->db->beginTransaction();
        try {
            // Muda o status para CONCLUIDA
            $model->status_compra = Compra::STATUS_CONCLUIDA;
            if (!$model->save()) {
                throw new \Exception('Erro ao salvar compra: ' . json_encode($model->errors));
            }

            // Atualiza estoque dos produtos
            $itensAtualizados = 0;
            $errosEstoque = [];

            foreach ($model->itens as $item) {
                if ($item->atualizarEstoque()) {
                    $itensAtualizados++;
                } else {
                    $errosEstoque[] = $item->produto->nome ?? 'Produto desconhecido';
                }
            }

            if (!empty($errosEstoque)) {
                throw new \Exception('Erro ao atualizar estoque dos produtos: ' . implode(', ', $errosEstoque));
            }

            // ====================================================================================
            // INTEGRAÇÃO FINANCEIRA: Gera Conta a Pagar automaticamente
            // ====================================================================================
            // Verifica se já existe conta para esta compra (evita duplicidade em caso de erro/retry)
            $contaExistente = \app\modules\contas_pagar\models\ContaPagar::find()
                ->where(['compra_id' => $model->id])
                ->exists();

            if (!$contaExistente) {
                $resultadoContas = $model->gerarContasPagar();
                if (!$resultadoContas['success']) {
                    throw new \Exception('Erro ao gerar Conta a Pagar: ' . ($resultadoContas['message'] ?? 'Erro desconhecido'));
                }
            }
            // ====================================================================================

            $transaction->commit();
            Yii::$app->session->setFlash('success', "Compra concluída com sucesso! O estoque de {$itensAtualizados} produto(s) foi atualizado.");
        } catch (\Exception $e) {
            $transaction->rollBack();
            Yii::$app->session->setFlash('error', 'Erro ao concluir compra: ' . $e->getMessage());
            Yii::error('Erro ao concluir compra: ' . $e->getMessage(), __METHOD__);
        }

        return $this->redirect(['view', 'id' => $model->id]);
    }

    /**
     * Cancela uma compra
     * IMPORTANTE: Se a compra já estava concluída, reverte o estoque
     * @param string $id
     * @return \yii\web\Response
     * @throws NotFoundHttpException se o modelo não for encontrado
     */
    public function actionCancelar($id)
    {
        $model = $this->findModel($id);

        if ($model->status_compra === Compra::STATUS_CANCELADA) {
            Yii::$app->session->setFlash('warning', 'Esta compra já está cancelada.');
            return $this->redirect(['view', 'id' => $model->id]);
        }

        $transaction = Yii::$app->db->beginTransaction();
        try {
            // Se a compra estava concluída, precisa reverter o estoque
            $estavaConcluida = ($model->status_compra === Compra::STATUS_CONCLUIDA);

            $model->status_compra = Compra::STATUS_CANCELADA;
            if (!$model->save()) {
                throw new \Exception('Erro ao salvar compra: ' . json_encode($model->errors));
            }

            // Cancela contas a pagar associadas que estejam pendentes
            $contasPagarClass = 'app\\modules\\contas_pagar\\models\\ContaPagar';
            if (class_exists($contasPagarClass)) {
                $contas = $contasPagarClass::find()->where(['compra_id' => $model->id])->all();
                foreach ($contas as $conta) {
                    if ($conta->status === $contasPagarClass::STATUS_PENDENTE) {
                        $conta->status = $contasPagarClass::STATUS_CANCELADA;
                        if (!$conta->save(false)) {
                            throw new \Exception('Erro ao cancelar conta a pagar vinculada: ' . json_encode($conta->errors));
                        }
                    }
                }
            }

            // Se estava concluída, reverte o estoque
            if ($estavaConcluida && !empty($model->itens)) {
                $itensRevertidos = 0;
                $errosEstoque = [];

                foreach ($model->itens as $item) {
                    if ($item->reverterEstoque()) {
                        $itensRevertidos++;
                    } else {
                        $errosEstoque[] = $item->produto->nome ?? 'Produto desconhecido';
                    }
                }

                if (!empty($errosEstoque)) {
                    throw new \Exception('Erro ao reverter estoque dos produtos: ' . implode(', ', $errosEstoque));
                }

                $transaction->commit();
                Yii::$app->session->setFlash('success', "Compra cancelada com sucesso! O estoque de {$itensRevertidos} produto(s) foi revertido.");
            } else {
                $transaction->commit();
                Yii::$app->session->setFlash('success', 'Compra cancelada com sucesso!');
            }
        } catch (\Exception $e) {
            $transaction->rollBack();
            Yii::$app->session->setFlash('error', 'Erro ao cancelar compra: ' . $e->getMessage());
            Yii::error('Erro ao cancelar compra: ' . $e->getMessage(), __METHOD__);
        }

        return $this->redirect(['view', 'id' => $model->id]);
    }

    /**
     * Deleta um modelo Compra existente.
     * @param string $id
     * @return \yii\web\Response
     * @throws NotFoundHttpException se o modelo não for encontrado
     */
    public function actionDelete($id)
    {
        $model = $this->findModel($id);

        // Não permite excluir compras concluídas
        if ($model->status_compra === Compra::STATUS_CONCLUIDA) {
            Yii::$app->session->setFlash('error', 'Não é possível excluir uma compra concluída.');
            return $this->redirect(['index']);
        }

        $transaction = Yii::$app->db->beginTransaction();
        try {
            $contasPagarClass = 'app\\modules\\contas_pagar\\models\\ContaPagar';
            if (class_exists($contasPagarClass)) {
                $contas = $contasPagarClass::find()->where(['compra_id' => $model->id])->all();
                foreach ($contas as $conta) {
                    if ($conta->status === 'PAGA') {
                        throw new \Exception("Não é possível excluir esta compra porque existe uma conta a pagar vinculada que já foi paga.");
                    }
                    $conta->delete();
                }
            }
            $model->delete();
            $transaction->commit();
            Yii::$app->session->setFlash('success', 'Compra excluída com sucesso!');
        } catch (\Exception $e) {
            $transaction->rollBack();
            Yii::$app->session->setFlash('error', 'Erro ao excluir compra: ' . $e->getMessage());
        }

        return $this->redirect(['index']);
    }

    /**
     * Histórico de compras por produto (com comparação de preços)
     * @param string $produto_id
     * @return string
     */
    public function actionHistoricoProduto($produto_id = null)
    {
        $produto = null;
        $historico = [];

        if ($produto_id) {
            $produto = Produto::findOne(['id' => $produto_id, 'usuario_id' => Yii::$app->user->id]);

            if ($produto) {
                // Busca histórico usando a view ou query direta
                $historico = Yii::$app->db->createCommand("
                    SELECT 
                        ic.produto_id,
                        p.nome AS nome_produto,
                        ic.compra_id,
                        c.data_compra,
                        c.fornecedor_id,
                        f.nome_fantasia AS nome_fornecedor,
                        ic.preco_unitario,
                        ic.quantidade,
                        ic.valor_total_item,
                        c.numero_nota_fiscal,
                        c.status_compra,
                        ROW_NUMBER() OVER (
                            PARTITION BY ic.produto_id, c.fornecedor_id 
                            ORDER BY c.data_compra DESC
                        ) AS ordem_compra_fornecedor
                    FROM prest_itens_compra ic
                    INNER JOIN prest_compras c ON ic.compra_id = c.id
                    INNER JOIN prest_produtos p ON ic.produto_id = p.id
                    INNER JOIN prest_fornecedores f ON c.fornecedor_id = f.id
                    WHERE ic.produto_id = :produto_id
                        AND c.usuario_id = :usuario_id
                        AND c.status_compra != 'CANCELADA'
                    ORDER BY c.data_compra DESC
                ", [
                    ':produto_id' => $produto_id,
                    ':usuario_id' => Yii::$app->user->id
                ])->queryAll();
            }
        }

        $produtos = Produto::find()
            ->where(['usuario_id' => \app\components\TenantHelper::getId(), 'ativo' => true])
            ->orderBy('nome')
            ->all();

        return $this->render('historico-produto', [
            'produto' => $produto,
            'produtos' => $produtos,
            'historico' => $historico,
        ]);
    }

    /**
     * Importar NFe via XML
     */
    public function actionImportarXml()
    {
        // Se o formulário de compra/itens for submetido para esta URL, delega para actionCreate
        if (Yii::$app->request->isPost && (Yii::$app->request->post('Compra') || Yii::$app->request->post('ItemCompra'))) {
            return $this->actionCreate();
        }

        $uploadModel = new \yii\base\DynamicModel(['file']);
        $uploadModel->addRule('file', 'file', ['extensions' => 'xml', 'checkExtensionByMimeType' => false]);

        if (Yii::$app->request->isPost) {
            $uploadModel->file = \yii\web\UploadedFile::getInstance($uploadModel, 'file');

            if ($uploadModel->file && $uploadModel->validate()) {
                try {
                    // Habilita captura de erros detalhados do XML
                    libxml_use_internal_errors(true);
                    $xmlContent = file_get_contents($uploadModel->file->tempName);
                    $xml = simplexml_load_string($xmlContent);

                    if ($xml === false) {
                        $errors = libxml_get_errors();
                        $errorMsg = "O arquivo enviado não é um XML válido.";
                        if (!empty($errors)) {
                            $errorDetail = [];
                            foreach ($errors as $error) {
                                $errorDetail[] = "Linha {$error->line}: " . trim($error->message);
                            }
                            $errorMsg .= " Detalhes: " . implode(' | ', $errorDetail);
                        }
                        libxml_clear_errors();
                        throw new \Exception($errorMsg);
                    }

                    // Namespace handling
                    $ns = $xml->getNamespaces(true);
                    $xml->registerXPathNamespace('nfe', $ns[''] ?? 'http://www.portalfiscal.inf.br/nfe');

                    // =========================================================
                    // 1. Dados da NFe
                    // =========================================================
                    // Tenta estruturas comuns (NFe -> infNFe ou direto infNFe)
                    $infNFe = $xml->NFe->infNFe ?? $xml->infNFe;

                    if (!$infNFe) {
                        throw new \Exception("Estrutura não reconhecida. Certifique-se que é uma NFe válida.");
                    }

                    $ide = $infNFe->ide;
                    $emit = $infNFe->emit;
                    $det = $infNFe->det;

                    // =========================================================
                    // 2. Criar Model Compra Preenchido
                    // =========================================================
                    $model = new Compra();
                    $model->usuario_id = \app\components\TenantHelper::getId();
                    $model->numero_nota_fiscal = (string)$ide->nNF;
                    $model->serie_nota_fiscal = (string)$ide->serie;

                    // Data (dhEmi ou dEmi)
                    $dataEmissao = (string)($ide->dhEmi ?: $ide->dEmi);
                    // Formato esperado BD: YYYY-MM-DD
                    $model->data_compra = substr($dataEmissao, 0, 10);
                    $model->data_vencimento = date('Y-m-d', strtotime('+30 days')); // Default
                    $model->status_compra = Compra::STATUS_PENDENTE;
                    $model->com_nota = true; // Importação de XML de NFe sempre tem nota

                    // Chave de acesso da NFe
                    $chaveAcesso = '';
                    if (isset($infNFe['Id'])) {
                        $chaveAcesso = preg_replace('/[^0-9]/', '', (string)$infNFe['Id']);
                    } elseif (isset($xml->protNFe->infProt->chNFe)) {
                        $chaveAcesso = (string)$xml->protNFe->infProt->chNFe;
                    }
                    $model->chave_acesso = $chaveAcesso ?: null;

                    // Totals e Impostos da NFe
                    if (isset($infNFe->total->ICMSTot)) {
                        $tot = $infNFe->total->ICMSTot;
                        $model->valor_produtos = (float)($tot->vProd ?? 0);
                        $model->valor_frete = (float)($tot->vFrete ?? 0);
                        $model->valor_seguro = (float)($tot->vSeg ?? 0);
                        $model->valor_desconto = (float)($tot->vDesc ?? 0);
                        $model->valor_outras_despesas = (float)($tot->vOutro ?? 0);
                        $model->valor_ipi = (float)($tot->vIPI ?? 0);
                        $model->valor_icms_st = (float)($tot->vST ?? 0);
                        $model->valor_fcp_st = (float)($tot->vFCPST ?? 0);
                        $model->valor_icms = (float)($tot->vICMS ?? 0);
                        $model->valor_base_icms = (float)($tot->vBC ?? 0);
                        $model->valor_pis = (float)($tot->vPIS ?? 0);
                        $model->valor_cofins = (float)($tot->vCOFINS ?? 0);
                        $model->valor_total = (float)($tot->vNF ?? 0);
                    }

                    // =========================================================
                    // 3. Fornecedor (Emitente)
                    // =========================================================
                    $cnpjEmit = (string)$emit->CNPJ;
                    $nomeEmit = (string)$emit->xNome; // Razão Social
                    $fantasiaEmit = (string)($emit->xFant ?? $emit->xNome); // Fantasia ou Razão

                    // Tenta encontrar Fornecedor no banco
                    $fornecedor = Fornecedor::find()
                        ->where(['usuario_id' => \app\components\TenantHelper::getId()])
                        ->andWhere(['=', new \yii\db\Expression("REGEXP_REPLACE(cnpj, '[^0-9]', '', 'g')"), $cnpjEmit])
                        ->one();

                    // Se não achou pelo CNPJ limpo, tenta busca normalizada (o que já estiver no banco)
                    if (!$fornecedor) {
                        $fornecedor = Fornecedor::find()
                            ->where(['usuario_id' => \app\components\TenantHelper::getId()])
                            ->andWhere(['like', 'cnpj', $cnpjEmit])
                            ->one();
                    }

                    // Se ainda não encontrou, cadastra o Fornecedor automaticamente com os dados do XML
                    if (!$fornecedor && !empty($cnpjEmit) && !empty($fantasiaEmit)) {
                        $novoFornecedor = new Fornecedor();
                        $novoFornecedor->usuario_id = \app\components\TenantHelper::getId();
                        $novoFornecedor->cnpj = $cnpjEmit;
                        $novoFornecedor->razao_social = $nomeEmit ?: $fantasiaEmit;
                        $novoFornecedor->nome_fantasia = $fantasiaEmit;
                        $novoFornecedor->inscricao_estadual = (string)($emit->IE ?? '');
                        if (isset($emit->enderEmit)) {
                            $novoFornecedor->endereco = (string)($emit->enderEmit->xLgr ?? '');
                            $novoFornecedor->numero = (string)($emit->enderEmit->nro ?? '');
                            $novoFornecedor->complemento = (string)($emit->enderEmit->xCpl ?? '');
                            $novoFornecedor->bairro = (string)($emit->enderEmit->xBairro ?? '');
                            $novoFornecedor->cidade = (string)($emit->enderEmit->xMun ?? '');
                            $novoFornecedor->estado = (string)($emit->enderEmit->UF ?? '');
                            $novoFornecedor->cep = (string)($emit->enderEmit->CEP ?? '');
                            $novoFornecedor->telefone = (string)($emit->enderEmit->fone ?? '');
                        }
                        $novoFornecedor->ativo = true;
                        if ($novoFornecedor->save()) {
                            $fornecedor = $novoFornecedor;
                            Yii::$app->session->setFlash('success', "Fornecedor cadastrado automaticamente: {$fantasiaEmit}");
                        }
                    }

                    // Busca configuração financeira global para cálculo de preço sugerido
                    $configFinanceira = DadosFinanceiros::getConfiguracaoGlobal(Yii::$app->user->id);

                    if ($fornecedor) {
                        $model->fornecedor_id = $fornecedor->id;
                        Yii::$app->session->setFlash('success', "Fornecedor identificado: " . ($fornecedor->nome_fantasia ?: $fornecedor->razao_social));
                    } else {
                        Yii::$app->session->setFlash('warning', "Fornecedor CNPJ {$cnpjEmit} ({$fantasiaEmit}) não encontrado. Verifique o cadastro.");
                    }

                    // =========================================================
                    // 4. Itens
                    // =========================================================
                    $itens = [];

                    foreach ($det as $itemXml) {
                        $prod = $itemXml->prod;

                        // Parse de valores float (pode variar locale, mas XML geralmente é ponto)
                        $qtd = (float)$prod->qCom;
                        $unidadeXml = (string)$prod->uCom;
                        $preco = (float)$prod->vUnCom;
                        $codigo = (string)$prod->cProd;
                        $nome = (string)$prod->xProd;
                        $ean = (string)$prod->cEAN;
                        $ncm = (string)($prod->NCM ?? '');
                        $cfop = (string)($prod->CFOP ?? '');

                        // Rateios e valores do item
                        $vFreteItem = (float)($prod->vFrete ?? 0);
                        $vSegItem = (float)($prod->vSeg ?? 0);
                        $vDescItem = (float)($prod->vDesc ?? 0);
                        $vOutroItem = (float)($prod->vOutro ?? 0);

                        // IPI do item
                        $vIPIItem = 0;
                        if (isset($itemXml->imposto->IPI->IPITrib->vIPI)) {
                            $vIPIItem = (float)$itemXml->imposto->IPI->IPITrib->vIPI;
                        }

                        // ICMS ST do item
                        $vSTItem = 0;
                        if (isset($itemXml->imposto->ICMS)) {
                            foreach ($itemXml->imposto->ICMS->children() as $icmsTag) {
                                if (isset($icmsTag->vICMSST)) {
                                    $vSTItem = (float)$icmsTag->vICMSST;
                                    break;
                                }
                            }
                        }

                        // 1. Tenta encontrar produto existente por EAN (se válido)
                        $produtoDb = null;
                        if (!empty($ean) && $ean !== 'SEM GTIN') {
                            $produtoDb = Produto::find()
                                ->where(['usuario_id' => \app\components\TenantHelper::getId(), 'codigo_barras' => $ean])
                                ->one();
                        }

                        // 2. Tenta encontrar produto existente por código ou nome
                        if (!$produtoDb) {
                            $produtoDb = Produto::find()
                                ->where(['usuario_id' => \app\components\TenantHelper::getId()])
                                ->andWhere([
                                    'OR',
                                    ['codigo_referencia' => trim($codigo)],
                                    ['nome' => trim($nome)]
                                ])
                                ->one();
                        }

                        // Determinação inteligente da Marca
                        $marcaItem = '';
                        if ($produtoDb && !empty($produtoDb->marca)) {
                            $marcaItem = $produtoDb->marca;
                        } else {
                            $infAdProd = (string)($itemXml->infAdProd ?? '');
                            if (!empty($infAdProd) && preg_match('/(?:MARCA|FABRICANTE)[:\s]+([^;,.\n\r]+)/i', $infAdProd, $mMarca)) {
                                $marcaItem = trim($mMarca[1]);
                            } else {
                                $marcaItem = $fantasiaEmit;
                            }
                        }

                        // Custo Unitário Real de Aquisição (Item com impostos e fretes rateados)
                        $custoItemTotal = ($preco * $qtd) + $vFreteItem + $vSegItem + $vOutroItem + $vIPIItem + $vSTItem - $vDescItem;
                        $custoRealUnit = $qtd > 0 ? round($custoItemTotal / $qtd, 5) : $preco;

                        $unidadesFracionaveis = ['KG', 'M', 'M3', 'L', 'TON', 'METRO', 'LITRO', 'CM', 'RL'];
                        $vendaFracionadaSugerida = $produtoDb ? (bool)$produtoDb->venda_fracionada : in_array(strtoupper($unidadeXml), $unidadesFracionaveis);

                        // 3. Define o EAN final: prioriza o do banco, depois o do XML, ou gera um novo
                        if ($produtoDb && !empty($produtoDb->codigo_barras)) {
                            $eanFinal = $produtoDb->codigo_barras;
                        } elseif (!empty($ean) && $ean !== 'SEM GTIN') {
                            $eanFinal = $ean;
                        } else {
                            // Gera novo código apenas se for realmente um produto novo sem EAN
                            $eanFinal = Produto::gerarCodigoBarrasAuto($cnpjEmit, Yii::$app->user->id);
                        }

                        // 4. Calcula Preço de Venda Sugerido baseado no Custo Real Unitário
                        $precoSugerido = 0;
                        try {
                            $precoSugerido = $configFinanceira->calcularPrecoVendaSugerido($custoRealUnit);
                        } catch (\Exception $e) {
                            $precoSugerido = round($custoRealUnit * 1.5, 2);
                        }

                        // 5. Calcula Níveis de Estoque (Baseados na Qtd comprada)
                        if ($vendaFracionadaSugerida) {
                            $estoqueMin = $qtd * 0.20;
                            $pontoCorte = $qtd * 0.50;
                            $estoqueMax = $qtd * 2.00;
                        } else {
                            $estoqueMin = ceil($qtd * 0.20);
                            $pontoCorte = ceil($qtd * 0.50);
                            $estoqueMax = ceil($qtd * 2.00);
                        }

                        $item = new ItemCompra();
                        $item->quantidade = $qtd;
                        $item->preco_unitario = $preco;
                        $item->valor_total_item = round($preco * $qtd, 2);
                        $item->valor_frete = $vFreteItem;
                        $item->valor_seguro = $vSegItem;
                        $item->valor_desconto = $vDescItem;
                        $item->valor_outras_despesas = $vOutroItem;
                        $item->valor_ipi = $vIPIItem;
                        $item->valor_icms_st = $vSTItem;
                        $item->custo_unitario_real = $custoRealUnit;
                        $item->ncm = $ncm;
                        $item->cfop = $cfop;
                        $item->marca = $marcaItem;
                        $item->nome_produto_temp = $nome;
                        $item->codigo_barras = $eanFinal;
                        $item->codigo_referencia_temp = $codigo;

                        // Transporta sugestões para a View e para o auto-cadastro
                        $item->preco_venda_sugerido_temp = $precoSugerido;
                        $item->estoque_minimo_temp = $estoqueMin;
                        $item->ponto_corte_temp = $pontoCorte;
                        $item->estoque_maximo_temp = $estoqueMax;
                        $item->venda_fracionada_temp = $vendaFracionadaSugerida;
                        $item->unidade_medida_temp = $unidadeXml;

                        if ($produtoDb) {
                            $item->produto_id = $produtoDb->id;
                            $item->categoria_id = $produtoDb->categoria_id;
                        }

                        $itens[] = $item;
                    }

                    Yii::$app->session->setFlash('info', "Leitura do XML concluída. Verifique os dados abaixo antes de salvar.");

                    // Carrega listas para a view
                    $tenantId = \app\components\TenantHelper::getId();
                    $fornecedores = Fornecedor::getListaDropdownArray($tenantId);
                    $categorias = Categoria::getListaDropdown($tenantId);
                    $produtos = Produto::find()
                        ->where(['usuario_id' => $tenantId, 'ativo' => true])
                        ->orderBy('nome')
                        ->all();

                    // Renderiza create com os dados preenchidos
                    return $this->render('create', [
                        'model' => $model,
                        'itens' => $itens,
                        'fornecedores' => $fornecedores,
                        'categorias' => $categorias,
                        'produtos' => $produtos,
                        'contasPagar' => [],
                    ]);
                } catch (\Exception $e) {
                    Yii::$app->session->setFlash('error', 'Erro ao processar XML: ' . $e->getMessage());
                }
            }
        }

        return $this->render('importar-xml', ['model' => $uploadModel]);
    }

    /**
     * Envia o pedido de compra via WhatsApp em formato PDF.
     * @param string $id
     * @return mixed
     */
    public function actionEnviarWhatsapp($id)
    {
        $model = $this->findModel($id);
        
        $request = Yii::$app->request;
        if ($request->isPost) {
            $telefone = $request->post('telefone');
            $legenda = $request->post('legenda');
            
            if (empty($telefone)) {
                Yii::$app->session->setFlash('error', 'O número de telefone é obrigatório.');
                return $this->redirect(['view', 'id' => $model->id]);
            }
            
            try {
                // 1. Gera o PDF da compra na memória
                $pdfContent = $this->gerarPdfCompra($model);
                $pdfBase64 = base64_encode($pdfContent);
                
                // 2. Dispara o PDF via Evolution API Go
                $service = new EvolutionService();
                $filename = 'Pedido_Compra_' . strtoupper(substr($model->id, 0, 8)) . '.pdf';
                
                $sucesso = $service->sendDocument(
                    $model->usuario_id,
                    $telefone,
                    $pdfBase64,
                    $filename,
                    $legenda ?: 'Segue em anexo o pedido de compra.'
                );
                
                if ($sucesso) {
                    Yii::$app->session->setFlash('success', 'Pedido de compra enviado com sucesso via WhatsApp!');
                } else {
                    Yii::$app->session->setFlash('error', 'Erro ao enviar o PDF via WhatsApp. Certifique-se de que sua instância está conectada.');
                }
            } catch (\Exception $e) {
                Yii::$app->session->setFlash('error', 'Falha ao processar e enviar o pedido: ' . $e->getMessage());
            }
        }
        
        return $this->redirect(['view', 'id' => $model->id]);
    }

    /**
     * Gera o PDF do Pedido de Compra usando a biblioteca mPDF.
     * @param Compra $model
     * @return string Conteúdo binário do PDF
     */
    private function gerarPdfCompra($model)
    {
        $content = $this->renderPartial('pdf', [
            'model' => $model,
        ]);

        $pdf = new Pdf([
            'mode' => Pdf::MODE_UTF8,
            'format' => Pdf::FORMAT_A4,
            'orientation' => Pdf::ORIENT_PORTRAIT,
            'destination' => Pdf::DEST_STRING,
            'content' => $content,
            'cssInline' => '
                body { font-family: Arial, sans-serif; font-size: 11px; color: #333; }
                .pedido-container { padding: 5px; }
                .header-pedido { width: 100%; border-bottom: 2px solid #1e3a8a; padding-bottom: 10px; margin-bottom: 20px; }
                .subtitle { font-size: 10px; color: #555; line-height: 1.4; margin-top: 5px; }
                .dados-compra { width: 100%; margin-bottom: 20px; border-collapse: collapse; }
                .dados-compra td { padding: 6px; }
                .dados-compra td.label { font-weight: bold; color: #1e3a8a; width: 100px; }
                table.tabela-itens { width: 100%; border-collapse: collapse; margin-top: 15px; margin-bottom: 15px; }
                table.tabela-itens th, table.tabela-itens td { border: 1px solid #ddd; padding: 6px; text-align: left; font-size: 10px; }
                table.tabela-itens th { background-color: #f3f4f6; font-weight: bold; color: #1f2937; text-transform: uppercase; }
                .text-right { text-align: right; }
                .text-center { text-align: center; }
                .resumo-financeiro { width: 100%; border-collapse: collapse; }
                .resumo-financeiro td { padding: 4px; font-size: 11px; }
                .resumo-financeiro td.label { text-align: right; font-weight: bold; padding-right: 10px; }
                .resumo-financeiro td.valor { text-align: right; font-weight: bold; width: 100px; }
                .total-destaque { font-size: 13px; font-weight: bold; color: #1e3a8a; }
                .footer-pedido { text-align: center; margin-top: 35px; font-size: 9px; color: #777; border-top: 1px dashed #ddd; padding-top: 10px; }
            ',
            'options' => ['title' => 'Pedido de Compra #' . substr($model->id, 0, 8)],
        ]);

        return $pdf->render();
    }

    /**
     * Cadastro rápido de produto via AJAX a partir da tela de compras
     * @return array
     */
    public function actionCadastroRapidoProduto()
    {
        Yii::$app->response->format = \yii\web\Response::FORMAT_JSON;

        if (!Yii::$app->request->isPost) {
            return ['success' => false, 'message' => 'Método inválido.'];
        }

        $tenantId = \app\components\TenantHelper::getId();
        $post = Yii::$app->request->post();

        $nome = trim($post['nome'] ?? '');
        $categoriaId = trim($post['categoria_id'] ?? '');

        if (empty($nome)) {
            return ['success' => false, 'message' => 'O nome do produto é obrigatório.'];
        }
        if (empty($categoriaId)) {
            return ['success' => false, 'message' => 'A categoria é obrigatória.'];
        }

        // Valida se categoria pertence à loja
        $categoria = Categoria::find()
            ->where(['id' => $categoriaId, 'usuario_id' => $tenantId])
            ->one();
        if (!$categoria) {
            return ['success' => false, 'message' => 'Categoria não encontrada ou não pertence à sua loja.'];
        }

        // Função de conversão monetária
        $parseMoney = function ($val) {
            if (is_numeric($val)) return (float)$val;
            if (empty($val)) return 0.0;
            $val = str_replace(['R$', ' '], '', (string)$val);
            if (strpos($val, ',') !== false) {
                $val = str_replace('.', '', $val);
                $val = str_replace(',', '.', $val);
            }
            return (float)$val;
        };

        $precoCusto = $parseMoney($post['preco_custo'] ?? 0);
        $precoVenda = $parseMoney($post['preco_venda_sugerido'] ?? 0);
        $estoqueMinimo = (float)($post['estoque_minimo'] ?? 0);
        $pontoCorte = (float)($post['ponto_corte'] ?? 0);
        $estoqueAtual = (float)($post['estoque_atual'] ?? 0);

        if ($precoCusto < 0) $precoCusto = 0;
        if ($precoVenda < 0) $precoVenda = 0;
        if ($estoqueMinimo < 0) $estoqueMinimo = 0;
        if ($pontoCorte < 0) $pontoCorte = 0;
        if ($estoqueAtual < 0) $estoqueAtual = 0;

        // Se o ponto de corte for menor que estoque mínimo, iguala para evitar erro de validação
        if ($pontoCorte < $estoqueMinimo) {
            $pontoCorte = $estoqueMinimo;
        }

        // Se preço de venda não foi informado ou é zero, calcula sugestão básica de margem de 50%
        if ($precoVenda <= 0) {
            $precoVenda = round($precoCusto * 1.5, 2);
        }

        $produto = new Produto();
        $produto->usuario_id = $tenantId;
        $produto->nome = $nome;
        $produto->categoria_id = $categoriaId;
        $produto->preco_custo = $precoCusto;
        $produto->preco_venda_sugerido = $precoVenda;
        $produto->estoque_minimo = $estoqueMinimo;
        $produto->ponto_corte = $pontoCorte;
        $produto->estoque_atual = $estoqueAtual;
        $produto->unidade_medida = !empty($post['unidade_medida']) ? trim($post['unidade_medida']) : 'UN';
        $produto->codigo_barras = !empty($post['codigo_barras']) ? trim($post['codigo_barras']) : null;
        $produto->marca = !empty($post['marca']) ? trim($post['marca']) : null;
        $produto->codigo_referencia = !empty($post['codigo_referencia']) ? trim($post['codigo_referencia']) : null;
        $produto->ncm = !empty($post['ncm']) ? trim($post['ncm']) : null;
        $produto->ativo = true;

        if ($precoVenda > $precoCusto && $precoVenda > 0) {
            $produto->margem_lucro_percentual = round((($precoVenda - $precoCusto) / $precoVenda) * 100, 2);
            if ($precoCusto > 0) {
                $produto->markup_percentual = round((($precoVenda - $precoCusto) / $precoCusto) * 100, 2);
            }
        }

        if (!$produto->save()) {
            $erros = [];
            foreach ($produto->errors as $msgs) {
                $erros = array_merge($erros, $msgs);
            }
            return [
                'success' => false,
                'message' => 'Erro ao cadastrar produto: ' . implode(' | ', $erros)
            ];
        }

        return [
            'success' => true,
            'message' => 'Produto "' . $produto->nome . '" cadastrado com sucesso!',
            'produto' => [
                'id' => $produto->id,
                'nome' => $produto->nome,
                'preco_custo' => (float)$produto->preco_custo,
                'preco_venda_sugerido' => (float)$produto->preco_venda_sugerido,
                'categoria_id' => $produto->categoria_id,
                'categoria_nome' => $categoria->nome,
                'codigo_barras' => $produto->codigo_barras ?: '',
                'marca' => $produto->marca ?: '',
                'unidade_medida' => $produto->unidade_medida ?: 'UN',
                'estoque_atual' => (float)$produto->estoque_atual,
                'estoque_minimo' => (float)$produto->estoque_minimo,
                'ponto_corte' => (float)$produto->ponto_corte,
            ]
        ];
    }

    /**
     * Retorna uma categoria ativa padrão para o tenant (ou cria "Geral" se não houver nenhuma).
     */
    protected function obterCategoriaPadraoTenant(string $tenantId): string
    {
        $padrao = Categoria::find()
            ->where(['usuario_id' => $tenantId, 'ativo' => true])
            ->andWhere(['IN', new \yii\db\Expression('LOWER(TRIM(nome))'), ['geral', 'diversos', 'sem categoria']])
            ->one();

        if (!$padrao) {
            $padrao = Categoria::find()
                ->where(['usuario_id' => $tenantId, 'ativo' => true])
                ->orderBy(['nome' => SORT_ASC])
                ->one();
        }

        if ($padrao) {
            return (string)$padrao->id;
        }

        $nova = new Categoria();
        $nova->usuario_id = $tenantId;
        $nova->nome = 'Geral';
        $nova->ativo = true;
        if ($nova->save()) {
            return (string)$nova->id;
        }

        throw new \Exception('Não foi possível definir uma categoria padrão para o produto.');
    }

    /**
     * Atualiza marca, NCM, sugestão de venda e unidade de um produto existente a partir dos dados editados na compra.
     */
    protected function sincronizarProdutoExistenteCompra(ItemCompra $item, array $itemData): void
    {
        $produtoDb = Produto::findOne([
            'id' => $item->produto_id,
            'usuario_id' => \app\components\TenantHelper::getId(),
        ]);
        if (!$produtoDb) {
            return;
        }

        $atualizarCamposProd = [];
        if (empty($produtoDb->marca) && !empty($item->marca)) {
            $produtoDb->marca = $item->marca;
            $atualizarCamposProd[] = 'marca';
        }
        if (empty($produtoDb->ncm) && !empty($item->ncm)) {
            $produtoDb->ncm = $item->ncm;
            $atualizarCamposProd[] = 'ncm';
        }
        if (!empty($itemData['preco_venda_sugerido_temp'])) {
            $precoSugerido = ItemCompra::parseDecimal($itemData['preco_venda_sugerido_temp']);
            if ($precoSugerido > 0 && abs((float)$produtoDb->preco_venda_sugerido - $precoSugerido) > 0.001) {
                $produtoDb->preco_venda_sugerido = $precoSugerido;
                $atualizarCamposProd[] = 'preco_venda_sugerido';
            }
        }
        if (!empty($itemData['unidade_medida_temp'])) {
            $unidade = strtoupper(trim($itemData['unidade_medida_temp']));
            if ($unidade !== '' && strtoupper((string)$produtoDb->unidade_medida) !== $unidade) {
                $produtoDb->unidade_medida = $unidade;
                $atualizarCamposProd[] = 'unidade_medida';
            }
        }

        if (!empty($atualizarCamposProd)) {
            $produtoDb->save(false, $atualizarCamposProd);
        }
    }

    /**
     * Encontra o modelo Compra baseado no valor da chave primária.
     * @param string $id
     * @return Compra o modelo carregado
     * @throws NotFoundHttpException se o modelo não for encontrado
     */
    protected function findModel($id)
    {
        if (($model = Compra::findOne(['id' => $id, 'usuario_id' => Yii::$app->user->id])) !== null) {
            return $model;
        }

        throw new NotFoundHttpException('A compra solicitada não existe.');
    }
}
