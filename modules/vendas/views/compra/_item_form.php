<div class="item-compra bg-gray-50 p-4 rounded-lg border border-gray-200" data-index="<?= $index ?>">
    <div class="flex justify-between items-center mb-3">
        <h4 class="font-semibold text-gray-900">Item <?= $index + 1 ?></h4>
        <button type="button" class="btn-remover-item px-3 py-1 bg-red-600 hover:bg-red-700 text-white text-sm font-semibold rounded transition duration-300">
            Remover
        </button>
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="sm:col-span-1 lg:col-span-2 relative autocomplete-container">
            <label class="block text-sm font-medium text-gray-700 mb-2">Produto *</label>

            <?php
            $nomeProduto = $item->nome_produto_temp ?? '';
            if ($item->produto_id) {
                // Find product name efficiently
                foreach ($produtos as $p) {
                    if ($p->id == $item->produto_id) {
                        $nomeProduto = $p->nome;
                        break;
                    }
                }
            }
            ?>

            <div class="flex gap-1.5">
                <input type="text"
                    class="input-search w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
                    placeholder="Digite para buscar..."
                    value="<?= \yii\helpers\Html::encode($nomeProduto) ?>"
                    autocomplete="off">
                <button type="button" class="btn-abrir-cadastro-rapido px-2.5 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-xs font-bold flex items-center gap-1 transition flex-shrink-0" title="Cadastrar Novo Produto">
                    <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4v16m8-8H4"/></svg>
                    <span class="hidden sm:inline">Novo</span>
                </button>
            </div>

            <?= $form->field($item, "[$index]produto_id", ['template' => '{input}', 'enableClientValidation' => false])->hiddenInput(['class' => 'input-produto-id', 'required' => false]) ?>
            <?= $form->field($item, "[$index]nome_produto_temp", ['template' => '{input}', 'enableClientValidation' => false])->hiddenInput(['class' => 'input-nome-produto-temp']) ?>
            <?= $form->field($item, "[$index]codigo_referencia_temp", ['template' => '{input}', 'enableClientValidation' => false])->hiddenInput(['class' => 'input-codigo-referencia-temp']) ?>

            <?= $form->field($item, "[$index]estoque_minimo_temp", ['template' => '{input}'])->hiddenInput(['class' => 'input-estoque-minimo-temp']) ?>
            <?= $form->field($item, "[$index]estoque_maximo_temp", ['template' => '{input}'])->hiddenInput(['class' => 'input-estoque-maximo-temp']) ?>
            <?= $form->field($item, "[$index]ponto_corte_temp", ['template' => '{input}'])->hiddenInput(['class' => 'input-ponto-corte-temp']) ?>
            <?= $form->field($item, "[$index]venda_fracionada_temp", ['template' => '{input}'])->hiddenInput(['class' => 'input-venda-fracionada-temp']) ?>

            <?= $form->field($item, "[$index]ncm", ['template' => '{input}'])->hiddenInput(['class' => 'input-ncm']) ?>
            <?= $form->field($item, "[$index]cfop", ['template' => '{input}'])->hiddenInput(['class' => 'input-cfop']) ?>
            <?= $form->field($item, "[$index]valor_desconto", ['template' => '{input}'])->hiddenInput(['class' => 'input-item-desconto']) ?>
            <?= $form->field($item, "[$index]valor_frete", ['template' => '{input}'])->hiddenInput(['class' => 'input-item-frete']) ?>
            <?= $form->field($item, "[$index]valor_seguro", ['template' => '{input}'])->hiddenInput(['class' => 'input-item-seguro']) ?>
            <?= $form->field($item, "[$index]valor_outras_despesas", ['template' => '{input}'])->hiddenInput(['class' => 'input-item-outras-despesas']) ?>
            <?= $form->field($item, "[$index]valor_ipi", ['template' => '{input}'])->hiddenInput(['class' => 'input-item-ipi']) ?>
            <?= $form->field($item, "[$index]valor_icms_st", ['template' => '{input}'])->hiddenInput(['class' => 'input-item-icms-st']) ?>
            <?= $form->field($item, "[$index]custo_unitario_real", ['template' => '{input}'])->hiddenInput(['class' => 'input-custo-unitario-real']) ?>

            <div class="autocomplete-results hidden absolute z-50 w-full bg-white border border-gray-300 rounded-b-lg shadow-lg max-h-60 overflow-y-auto top-[70px]"></div>
        </div>
        <div class="relative autocomplete-container-categoria">
            <label class="block text-sm font-medium text-gray-700 mb-2">Categoria *</label>

            <?php
            $nomeCategoria = '';
            if ($item->categoria_id && isset($categorias[$item->categoria_id])) {
                $nomeCategoria = $categorias[$item->categoria_id];
            }
            ?>

            <div class="relative">
                <input type="text"
                    class="input-search-categoria w-full pl-3 pr-8 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    placeholder="Selecione ou busque a categoria..."
                    value="<?= \yii\helpers\Html::encode($nomeCategoria) ?>"
                    autocomplete="off">
                <div class="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2 text-gray-500">
                    <svg class="h-4 w-4 fill-current" viewBox="0 0 20 20">
                        <path d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" />
                    </svg>
                </div>
            </div>

            <?= $form->field($item, "[$index]categoria_id", ['template' => '{input}', 'enableClientValidation' => true])->hiddenInput(['class' => 'input-categoria-id', 'required' => true]) ?>

            <div class="autocomplete-results-categoria hidden absolute z-50 w-full bg-white border border-gray-300 rounded-b-lg shadow-lg max-h-60 overflow-y-auto top-[70px]"></div>
        </div>
        <div class="grid grid-cols-2 gap-4 sm:col-span-1">
            <div>
                <?= $form->field($item, "[$index]quantidade", ['enableClientValidation' => false])->textInput([
                    'type' => 'text',
                    'inputmode' => 'decimal',
                    'class' => 'input-quantidade w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent',
                    'value' => $item->quantidade ?? ''
                ])->label('Qtd.') ?>
            </div>
            <div>
                <?php
                $precoVal = (isset($item->preco_unitario) && $item->preco_unitario !== '') ? $item->getPrecoUnitarioFormatado() : '0,00000';
                ?>
                <?= $form->field($item, "[$index]preco_unitario", ['enableClientValidation' => false])->textInput([
                    'class' => 'input-preco input-preco-unitario w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent',
                    'value' => $precoVal,
                    'placeholder' => '0,00000',
                    'inputmode' => 'numeric'
                ])->label('Preço') ?>
            </div>
        </div>
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
        <div>
            <?= $form->field($item, "[$index]codigo_barras", ['enableClientValidation' => false])->textInput([
                'class' => 'input-codigo-barras w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent',
                'value' => $item->codigo_barras ?? '',
                'placeholder' => 'EAN/GTIN'
            ])->label('Cód. Barras') ?>
        </div>
        <div>
            <?= $form->field($item, "[$index]marca", ['enableClientValidation' => false])->textInput([
                'class' => 'input-marca w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent',
                'value' => $item->marca ?? '',
                'placeholder' => 'Marca do produto'
            ])->label('Marca') ?>
        </div>
        <div>
            <label class="block text-sm font-medium text-gray-700 mb-2">NCM</label>
            <input type="text"
                class="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-gray-700 text-sm"
                value="<?= \yii\helpers\Html::encode($item->ncm ?? '') ?>"
                placeholder="Ex: 8481.80.19"
                onchange="this.closest('.item-compra').querySelector('.input-ncm').value = this.value;">
        </div>
    </div>
    <div class="mt-2 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pt-3 border-t border-gray-100">
        <div class="flex flex-wrap items-center gap-3">
            <?php
            $precoSugeridoVal = (!empty($item->preco_venda_sugerido_temp) && (float)$item->preco_venda_sugerido_temp > 0)
                ? number_format((float)$item->preco_venda_sugerido_temp, 2, ',', '.')
                : '';
            $unidadeAtual = strtoupper(trim((string)($item->unidade_medida_temp ?? 'UN'))) ?: 'UN';
            $unidadesPadrao = ['UN', 'PAR', 'CX', 'KG', 'MT', 'M2', 'LT', 'PCT', 'SC'];
            if (!in_array($unidadeAtual, $unidadesPadrao, true)) {
                array_unshift($unidadesPadrao, $unidadeAtual);
            }
            ?>
            <div class="preco-sugerido-container flex items-center gap-1.5">
                <label class="text-xs font-medium text-blue-600 uppercase tracking-wider whitespace-nowrap">Sugestão de Venda:</label>
                <div class="flex items-center border border-blue-200 rounded-md bg-white overflow-hidden focus-within:ring-2 focus-within:ring-blue-500">
                    <span class="px-2 py-1 text-xs font-semibold text-blue-700 bg-blue-50 border-r border-blue-200">R$</span>
                    <input type="text"
                        name="ItemCompra[<?= $index ?>][preco_venda_sugerido_temp]"
                        value="<?= \yii\helpers\Html::encode($precoSugeridoVal) ?>"
                        placeholder="0,00"
                        inputmode="decimal"
                        class="input-preco-venda-sugerido-temp w-24 px-2 py-1 text-sm font-bold text-blue-700 focus:outline-none">
                </div>
            </div>
            <?php if (!empty($item->custo_unitario_real) && abs((float)$item->custo_unitario_real - (float)$item->preco_unitario) > 0.001): ?>
                <div class="flex items-center gap-1 bg-amber-50 text-amber-800 px-2 py-0.5 rounded text-xs border border-amber-200" title="Custo real incluindo rateio de impostos e fretes da nota">
                    <span class="font-medium">Custo Real:</span>
                    <span class="font-bold">R$ <?= number_format($item->custo_unitario_real, 2, ',', '.') ?></span>
                </div>
            <?php endif; ?>
            <div class="flex items-center gap-1.5">
                <label class="text-[11px] text-gray-600 font-semibold uppercase">Und:</label>
                <select name="ItemCompra[<?= $index ?>][unidade_medida_temp]"
                    class="input-unidade-medida-temp px-2 py-1 text-xs font-bold text-blue-700 bg-white border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-transparent uppercase">
                    <?php foreach ($unidadesPadrao as $undOpt): ?>
                        <option value="<?= \yii\helpers\Html::encode($undOpt) ?>" <?= $unidadeAtual === $undOpt ? 'selected' : '' ?>>
                            <?= \yii\helpers\Html::encode($undOpt) ?>
                        </option>
                    <?php endforeach; ?>
                </select>
                <?php if ($item->venda_fracionada_temp): ?>
                    <span class="px-1.5 py-0.5 bg-blue-100 text-blue-700 text-[10px] font-bold rounded">FRACIONADO</span>
                <?php endif; ?>
            </div>
        </div>
        <div class="text-right w-full sm:w-auto">
            <span class="text-sm text-gray-600">Subtotal: </span>
            <span class="text-base font-semibold text-gray-900 item-subtotal">R$ 0,00</span>
        </div>
    </div>
</div>