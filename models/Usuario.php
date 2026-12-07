<?php

namespace app\models;

use app\models\Assinaturas;
use app\models\Modulo;
use app\models\Pagamentos;
use app\models\UsuarioModulo;
use app\modules\vendas\models\CarteiraCobranca;
use app\modules\vendas\models\Categoria;
use app\modules\vendas\models\Clientes;
use app\modules\vendas\models\Colaborador;
use app\modules\vendas\models\Comissao;
use app\modules\vendas\models\Configuracao;
use app\modules\vendas\models\EstoqueMovimentacoes;
use app\modules\vendas\models\FormaPagamento;
use app\modules\vendas\models\HistoricoCobranca;
use app\modules\vendas\models\Orcamento;
use app\modules\vendas\models\Parcela;
use app\modules\vendas\models\PeriodosCobranca;
use app\modules\vendas\models\Produto;
use app\modules\vendas\models\Regioes;
use app\modules\vendas\models\RegraParcelamento;
use app\modules\vendas\models\RotaCobranca;
use app\modules\vendas\models\Venda;
use app\modules\vendas\models\Vendedor;
use app\components\JwtHelper;
use Yii;
// ✅ IMPORTAÇÕES ADICIONADAS
use yii\web\IdentityInterface;
use yii\base\NotSupportedException;

/**
 * Model class for table "prest_usuarios".
 *
 * (Propriedades @property... omitidas por brevidade)
 *
 */
// ✅ CLASSE AGORA IMPLEMENTA A INTERFACE
class Usuario extends \yii\db\ActiveRecord implements IdentityInterface
{
    /**
     * {@inheritdoc}
     */
    public static function tableName()
    {
        return 'prest_usuarios';
    }

    /**
     * {@inheritdoc}
     */
    public function rules()
    {
        return [
            [['email', 'auth_key', 'password_reset_token', 'password_reset_expires_at', 'password_reset_code_hash', 'mercadopago_public_key', 'mercadopago_access_token', 'mp_access_token', 'mp_refresh_token', 'mp_public_key', 'mp_user_id', 'mp_token_expiration', 'asaas_api_key', 'blocked_at', 'confirmed_at'], 'default', 'value' => null],
            [['password_reset_attempts'], 'integer'],
            [['password_reset_attempts'], 'default', 'value' => 0],
            [['id', 'nome', 'hash_senha', 'cpf', 'telefone', 'username'], 'required'],
            [['id'], 'string'],
            [['data_criacao', 'data_atualizacao', 'blocked_at', 'confirmed_at', 'mp_token_expiration', 'password_reset_expires_at'], 'safe'],
            [['api_de_pagamento', 'mercadopago_sandbox', 'asaas_sandbox', 'eh_dono_loja', 'is_admin', 'pix_estatico_liberado_admin'], 'boolean'],
            [['api_de_pagamento'], 'default', 'value' => false],
            [['eh_dono_loja'], 'default', 'value' => false],
            [['is_admin'], 'default', 'value' => false],
            [['pix_estatico_liberado_admin'], 'default', 'value' => false],
            [['pix_estatico_limite_vendas', 'pix_estatico_vendas_realizadas'], 'integer'],
            [['pix_estatico_limite_vendas'], 'default', 'value' => 0],
            [['pix_estatico_vendas_realizadas'], 'default', 'value' => 0],
            [['mercadopago_sandbox'], 'default', 'value' => true],
            [['asaas_sandbox'], 'default', 'value' => true],
            [['status_loja'], 'string', 'max' => 20],
            [['status_loja'], 'default', 'value' => 'ativa'],
            [['status_loja'], 'in', 'range' => ['pendente', 'ativa', 'suspensa', 'rejeitada']],
            [['nome', 'email', 'catalogo_path'], 'string', 'max' => 100],
            [['username'], 'string', 'max' => 50],
            [['username'], 'unique'],
            [['hash_senha', 'password_reset_token', 'password_reset_code_hash', 'mercadopago_public_key', 'mercadopago_access_token', 'mp_access_token', 'mp_refresh_token', 'mp_public_key', 'mp_user_id', 'asaas_api_key'], 'string', 'max' => 255],
            [['cpf'], 'string', 'max' => 20],
            [['telefone'], 'string', 'max' => 30],
            [['auth_key'], 'string', 'max' => 32],
            [['gateway_pagamento'], 'string', 'max' => 50],
            [['gateway_pagamento'], 'default', 'value' => 'nenhum'],
            [['gateway_pagamento'], 'in', 'range' => ['nenhum', 'mercadopago', 'asaas']],
            [['catalogo_path'], 'default', 'value' => 'catalogo', 'when' => function ($model) {
                return (bool)$model->eh_dono_loja;
            }],
            [['catalogo_path'], 'default', 'value' => null, 'when' => function ($model) {
                return !(bool)$model->eh_dono_loja;
            }],
            [['taxa_comissao'], 'number', 'min' => 0, 'max' => 100],
            [['taxa_comissao'], 'default', 'value' => null],
            // Campos de endereço
            [['endereco'], 'string', 'max' => 255],
            [['bairro', 'cidade'], 'string', 'max' => 100],
            [['estado'], 'string', 'max' => 2],
            // CPF único apenas para donos de loja (signup SaaS).
            // Colaboradores compartilham o mesmo prest_usuarios entre lojas —
            // a unicidade por loja é garantida por Colaborador::validateCpfUnico().
            [['cpf'], 'unique', 'when' => function ($model) {
                return (bool)$model->eh_dono_loja;
            }],
            [['id'], 'unique'],
        ];
    }

    /**
     * {@inheritdoc}
     */
    public function beforeValidate()
    {
        if ($this->isNewRecord) {
            if (empty($this->id) || $this->id instanceof \yii\db\Expression) {
                $this->id = (string) Yii::$app->db->createCommand("SELECT gen_random_uuid()")->queryScalar();
            }
            if (empty($this->auth_key)) {
                $this->generateAuthKey();
            }
        }
        return parent::beforeValidate();
    }

    /**
     * {@inheritdoc}
     */
    public function attributeLabels()
    {
        // ... (attributeLabels originais)
        return [
            'id' => 'ID',
            'nome' => 'Nome',
            'username' => 'Usuário',
            'email' => 'Email',
            'hash_senha' => 'Hash Senha',
            'data_criacao' => 'Data Criacao',
            'data_atualizacao' => 'Data Atualizacao',
            'cpf' => 'Cpf',
            'telefone' => 'Telefone',
            'auth_key' => 'Auth Key',
            'eh_dono_loja' => 'É Dono da Loja',
            'blocked_at' => 'Bloqueado em',
            'confirmed_at' => 'Confirmado em',
            'api_de_pagamento' => 'API de Pagamento',
            'mercadopago_public_key' => 'Mercado Pago - Public Key',
            'mercadopago_access_token' => 'Mercado Pago - Access Token',
            'mp_access_token' => 'MP OAuth - Access Token (seller)',
            'mp_refresh_token' => 'MP OAuth - Refresh Token',
            'mp_public_key' => 'MP OAuth - Public Key',
            'mp_user_id' => 'MP OAuth - User ID',
            'mp_token_expiration' => 'MP OAuth - Expiração do Token',
            'mercadopago_sandbox' => 'Mercado Pago - Modo Sandbox',
            'taxa_comissao' => 'Taxa de Comissão / Split (%)',
            'asaas_api_key' => 'Asaas - API Key',
            'asaas_sandbox' => 'Asaas - Modo Sandbox',
            'pix_estatico_liberado_admin' => 'PIX Estático Liberado pelo Admin',
            'pix_estatico_limite_vendas' => 'Limite de Vendas PIX Estático',
            'pix_estatico_vendas_realizadas' => 'Vendas Realizadas via PIX Estático',
            'gateway_pagamento' => 'Gateway de Pagamento',
            'catalogo_path' => 'Caminho do Catálogo',
        ];
    }

    /**
     * Retorna a taxa de comissão efetiva em porcentagem (ex: 0.99 para 0.99%, 0.5 para 0.5%, 1.5 para 1.5%).
     * Se a loja tiver taxa customizada, usa ela; caso contrário, busca a taxa padrão da plataforma.
     */
    public function getTaxaComissaoEfetivaPercentual(): float
    {
        if ($this->taxa_comissao !== null && $this->taxa_comissao !== '') {
            $taxa = (float)$this->taxa_comissao;
            // Se foi salvo em fração decimal menor que 0.1 (ex: 0.0099 ou 0.005), normaliza para percentual (0.99 ou 0.5)
            return ($taxa > 0 && $taxa < 0.1) ? round($taxa * 100, 2) : round($taxa, 2);
        }

        $defaultDecimal = Yii::$app->params['pulse_platform_fee_percent'] ?? 0.0099;
        return round((float)$defaultDecimal * 100, 2);
    }

    /**
     * Retorna a taxa de comissão em fração decimal pronta para multiplicação direta (ex: 0.0099 para 0.99%).
     */
    public function getTaxaComissaoEfetivaDecimal(): float
    {
        return round($this->getTaxaComissaoEfetivaPercentual() / 100, 4);
    }

    /**
     * Retorna a taxa de comissão formatada para exibição em telas com suporte a até 2 casas decimais (ex: "0,99%", "0,5%", "1,5%", "Isento (0%)").
     */
    public function getTaxaComissaoFormatada(): string
    {
        $pct = $this->getTaxaComissaoEfetivaPercentual();
        if ($pct <= 0) {
            return 'Isento (0%)';
        }
        // Suporta até 2 casas decimais (ex: 1%, 0,5%, 0,99%)
        $casas = ($pct == (int)$pct) ? 0 : ((round($pct, 1) == $pct) ? 1 : 2);
        return number_format($pct, $casas, ',', '.') . '%';
    }

    // ===================================================================
    // ✅ INÍCIO: MÉTODOS DA IDENTITYINTERFACE
    // ===================================================================

    /**
     * {@inheritdoc}
     */
    public static function findIdentity($id)
    {
        $usuario = static::findOne(['id' => $id]);
        if ($usuario) {
            // Converte valores boolean do PostgreSQL após ler do banco
            $usuario->converterBooleanFields();
        }
        return $usuario;
    }

    /**
     * Converte valores boolean do PostgreSQL para PHP boolean
     * PostgreSQL pode retornar 't'/'f' como string
     */
    protected function converterBooleanFields()
    {
        // Converte eh_dono_loja
        if (property_exists($this, 'eh_dono_loja') && isset($this->eh_dono_loja)) {
            $valorOriginal = $this->eh_dono_loja;

            if (is_string($valorOriginal)) {
                $this->eh_dono_loja = (strtolower(trim($valorOriginal)) === 't' || strtolower(trim($valorOriginal)) === 'true' || $valorOriginal === '1');
                Yii::info("converteBooleanFields - eh_dono_loja de '{$valorOriginal}' para " . ($this->eh_dono_loja ? 'true' : 'false'), __METHOD__);
            } elseif ($valorOriginal === 1 || $valorOriginal === '1') {
                $this->eh_dono_loja = true;
            } elseif ($valorOriginal === 0 || $valorOriginal === '0' || $valorOriginal === false) {
                $this->eh_dono_loja = false;
            } elseif ($valorOriginal === true) {
                $this->eh_dono_loja = true;
            } else {
                $this->eh_dono_loja = false;
            }
        }

        // Converte outros campos boolean (inclui is_admin)
        $booleanFields = ['api_de_pagamento', 'mercadopago_sandbox', 'asaas_sandbox', 'is_admin'];
        foreach ($booleanFields as $field) {
            if (property_exists($this, $field) && isset($this->$field)) {
                if (is_string($this->$field)) {
                    $this->$field = (strtolower(trim($this->$field)) === 't' || strtolower(trim($this->$field)) === 'true' || $this->$field === '1');
                } elseif ($this->$field === 1) {
                    $this->$field = true;
                } elseif ($this->$field === 0) {
                    $this->$field = false;
                }
            }
        }
    }

    /**
     * Hook afterFind para converter boolean fields
     * Este método é chamado automaticamente pelo Yii2 após ler um registro do banco
     */
    public function afterFind()
    {
        parent::afterFind();
        $this->converterBooleanFields();
    }

    /**
     * Override __get para garantir conversão ao acessar o atributo e compatibilidade com propriedades de loja
     */
    public function __get($name)
    {
        if ($name === 'nome_loja') {
            return $this->getNomeLoja();
        }
        if ($name === 'slug') {
            return $this->getSlug();
        }

        $value = parent::__get($name);

        // Se for um campo boolean e ainda não foi convertido, converte
        if (in_array($name, ['eh_dono_loja', 'api_de_pagamento', 'mercadopago_sandbox', 'asaas_sandbox'])) {
            if (is_string($value)) {
                $converted = (strtolower(trim($value)) === 't' || strtolower(trim($value)) === 'true' || $value === '1');
                // Atualiza o valor no objeto para não precisar converter novamente
                $this->$name = $converted;
                Yii::info("🔍 __get - Campo {$name} convertido de '{$value}' (string) para " . ($converted ? 'true' : 'false'), __METHOD__);
                return $converted;
            } elseif ($value === 1 || $value === '1') {
                $this->$name = true;
                return true;
            } elseif ($value === 0 || $value === '0' || $value === false) {
                $this->$name = false;
                return false;
            }
        }

        return $value;
    }

    /**
     * Override __isset para suportar propriedades virtuais
     */
    public function __isset($name)
    {
        if (in_array($name, ['nome_loja', 'slug', 'nome_fantasia', 'razao_social'])) {
            return true;
        }
        return parent::__isset($name);
    }

    /**
     * {@inheritdoc}
     */
    public static function findIdentityByAccessToken($token, $type = null)
    {
        $secret = Yii::$app->request->cookieValidationKey;
        $payload = JwtHelper::decode($token, $secret);

        if ($payload && isset($payload['sub'])) {
            return static::findIdentity($payload['sub']);
        }

        return null;
    }

    /**
     * Gera um Token JWT para o usuário
     * @return string
     */
    public function generateJwt()
    {
        $secret = Yii::$app->request->cookieValidationKey;
        $payload = [
            'sub' => $this->id,
            'username' => $this->username,
            'exp' => time() + (3600 * 24 * 30), // 30 dias de expiração
            'iat' => time(),
        ];

        return JwtHelper::encode($payload, $secret);
    }

    /**
     * {@inheritdoc}
     */
    public function getId()
    {
        return $this->getPrimaryKey();
    }

    /**
     * {@inheritdoc}
     */
    public function getAuthKey()
    {
        return $this->auth_key;
    }

    /**
     * {@inheritdoc}
     */
    public function validateAuthKey($authKey)
    {
        return $this->getAuthKey() === $authKey;
    }

    /**
     * Retorna o ID da empresa/loja (tenant ID).
     * Se o usuário for dono da loja, retorna seu próprio ID.
     * Se for colaborador, retorna o ID do dono da loja (usuario_id do colaborador).
     * 
     * @return string
     */
    public function getTenantId($forcarLojaId = null)
    {
        // 1. Se passou um ID de loja específico, valida se o usuário tem permissão para ele
        if (!empty($forcarLojaId)) {
            if (($this->eh_dono_loja === true || $this->eh_dono_loja === 't' || $this->eh_dono_loja === 1) && $this->id === $forcarLojaId) {
                return $forcarLojaId;
            }
            $vinculo = \app\modules\vendas\models\Colaborador::find()
                ->where([
                    'prest_usuario_login_id' => $this->id,
                    'usuario_id'             => $forcarLojaId,
                    'ativo'                  => true,
                ])
                ->one();
            if ($vinculo) {
                return $forcarLojaId;
            }
        }

        // 2. Se for dono de loja e não estiver forçando outra loja
        if ($this->eh_dono_loja === true || $this->eh_dono_loja === 't' || $this->eh_dono_loja === 1) {
            return $this->id;
        }

        // 3. Se houver loja ativa na sessão (para colaboradores vinculados a mais de uma loja no painel web)
        if (Yii::$app->has('session') && Yii::$app->session->has('loja_ativa_id')) {
            $lojaAtivaId = Yii::$app->session->get('loja_ativa_id');
            if (!empty($lojaAtivaId)) {
                $vinculo = \app\modules\vendas\models\Colaborador::find()
                    ->where([
                        'prest_usuario_login_id' => $this->id,
                        'usuario_id'             => $lojaAtivaId,
                        'ativo'                  => true,
                    ])
                    ->one();
                if ($vinculo) {
                    return $lojaAtivaId;
                }
            }
        }

        // 4. Tenta buscar o primeiro colaborador ativo usando o ID deste usuário
        $colaborador = \app\modules\vendas\models\Colaborador::find()
            ->where(['prest_usuario_login_id' => $this->id])
            ->andWhere(['ativo' => true])
            ->one();

        if ($colaborador) {
            return $colaborador->usuario_id;
        }

        return $this->id;
    }

    /**
     * Retorna a lista de todas as lojas às quais este usuário tem permissão de acesso.
     * Inclui a própria loja (se for dono) e as lojas onde ele é colaborador ativo.
     *
     * @return array
     */
    public function getLojasDisponiveis(): array
    {
        $lojas = [];
        $lojasIdsAdicionadas = [];

        // 1. Se for dono de loja, adiciona sua própria loja
        if ($this->eh_dono_loja === true || $this->eh_dono_loja === 't' || $this->eh_dono_loja === 1) {
            $lojaConfig = \app\modules\vendas\models\LojaConfiguracao::findOne(['usuario_id' => $this->id]);
            $nomeLoja = $lojaConfig ? ($lojaConfig->nome_fantasia ?: ($lojaConfig->nome_loja ?: $this->nome)) : $this->nome;

            $lojas[] = [
                'loja_id'        => (string)$this->id,
                'nome'           => $nomeLoja ?: 'Minha Loja',
                'nome_fantasia'  => ($lojaConfig && $lojaConfig->nome_fantasia) ? $lojaConfig->nome_fantasia : $nomeLoja,
                'logo_url'       => $lojaConfig ? $lojaConfig->getLogoUrl() : null,
                'papel'          => 'dono',
                'colaborador_id' => null,
                'eh_vendedor'    => true,
                'eh_cobrador'    => true,
                'eh_dono'        => true,
            ];
            $lojasIdsAdicionadas[(string)$this->id] = true;
        }

        // 2. Lojas onde o usuário está cadastrado como colaborador ativo
        $colaboradores = \app\modules\vendas\models\Colaborador::find()
            ->where(['prest_usuario_login_id' => $this->id, 'ativo' => true])
            ->all();

        foreach ($colaboradores as $colab) {
            $lojaIdStr = (string)$colab->usuario_id;
            if (isset($lojasIdsAdicionadas[$lojaIdStr])) {
                continue;
            }

            $donoLoja = static::findOne($colab->usuario_id);
            if (!$donoLoja) {
                continue;
            }

            $lojaConfig = \app\modules\vendas\models\LojaConfiguracao::findOne(['usuario_id' => $colab->usuario_id]);
            $nomeLoja = $lojaConfig ? ($lojaConfig->nome_fantasia ?: ($lojaConfig->nome_loja ?: $donoLoja->nome)) : $donoLoja->nome;

            $papel = 'colaborador';
            if ($colab->eh_administrador) {
                $papel = 'administrador';
            } elseif ($colab->eh_vendedor) {
                $papel = 'vendedor';
            } elseif ($colab->eh_cobrador) {
                $papel = 'cobrador';
            }

            $lojas[] = [
                'loja_id'        => $lojaIdStr,
                'nome'           => $nomeLoja ?: 'Loja',
                'nome_fantasia'  => ($lojaConfig && $lojaConfig->nome_fantasia) ? $lojaConfig->nome_fantasia : $nomeLoja,
                'logo_url'       => $lojaConfig ? $lojaConfig->getLogoUrl() : null,
                'papel'          => $papel,
                'colaborador_id' => (string)$colab->id,
                'eh_vendedor'    => (bool)$colab->eh_vendedor,
                'eh_cobrador'    => (bool)$colab->eh_cobrador,
                'eh_dono'        => false,
            ];
            $lojasIdsAdicionadas[$lojaIdStr] = true;
        }

        return $lojas;
    }

    // ===================================================================
    // ✅ FIM: MÉTODOS DA IDENTITYINTERFACE
    // ===================================================================


    // ===================================================================
    // ✅ INÍCIO: HELPERS DE SENHA E AUTH_KEY
    // ===================================================================

    /**
     * Gera hash da senha e armazena em 'hash_senha'
     * @param string $senha
     */
    public function setPassword($senha)
    {
        $this->hash_senha = Yii::$app->security->generatePasswordHash($senha);
    }

    /**
     * Gera um novo "auth key" para o login "lembrar-me"
     */
    public function generateAuthKey()
    {
        $this->auth_key = Yii::$app->security->generateRandomString();
    }

    /**
     * Gera token temporário para redefinição de senha (padrão: válido por 1 hora).
     */
    public function generatePasswordResetToken(int $ttlSeconds = 3600): void
    {
        $this->password_reset_token = Yii::$app->security->generateRandomString(48) . '_' . time();
        $this->password_reset_expires_at = date('Y-m-d H:i:s', time() + $ttlSeconds);
    }

    /**
     * Verifica se o token ainda está dentro da validade.
     */
    public function isPasswordResetTokenValid(?string $token): bool
    {
        if (empty($token) || empty($this->password_reset_token) || !hash_equals($this->password_reset_token, $token)) {
            return false;
        }
        if (empty($this->password_reset_expires_at)) {
            return false;
        }
        return strtotime($this->password_reset_expires_at) >= time();
    }

    /**
     * Verifica se já houve solicitação recente para evitar spam de e-mails.
     */
    public function isRecentlyRequestedPasswordReset(int $cooldownSeconds = 120, int $ttlSeconds = 3600): bool
    {
        if (empty($this->password_reset_token) || empty($this->password_reset_expires_at)) {
            return false;
        }
        $issuedAt = strtotime($this->password_reset_expires_at) - $ttlSeconds;
        return (time() - $issuedAt) < $cooldownSeconds;
    }

    /**
     * Busca usuário ativo por token válido de redefinição de senha.
     */
    public static function findByPasswordResetToken(?string $token): ?self
    {
        if (empty($token)) {
            return null;
        }
        $usuario = static::findOne(['password_reset_token' => $token]);
        if (!$usuario || $usuario->isBlocked() || !$usuario->isPasswordResetTokenValid($token)) {
            return null;
        }
        return $usuario;
    }

    /**
     * Gera token temporário e código OTP de 6 dígitos para redefinição (padrão: 15 min).
     */
    public function generatePasswordResetOtp(int $ttlSeconds = 900): string
    {
        $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        $this->password_reset_token = Yii::$app->security->generateRandomString(48) . '_' . time();
        $this->password_reset_code_hash = Yii::$app->security->generatePasswordHash($code);
        $this->password_reset_expires_at = date('Y-m-d H:i:s', time() + $ttlSeconds);
        $this->password_reset_attempts = 0;
        return $code;
    }

    /**
     * Valida código OTP de 6 dígitos com proteção contra força bruta (máx. 5 tentativas).
     */
    public function verifyPasswordResetOtp(?string $code): bool
    {
        $codeClean = preg_replace('/\D/', '', (string) $code);
        if (strlen($codeClean) !== 6 || empty($this->password_reset_code_hash) || empty($this->password_reset_expires_at)) {
            return false;
        }
        if (strtotime($this->password_reset_expires_at) < time() || (int) $this->password_reset_attempts >= 5) {
            return false;
        }
        if (Yii::$app->security->validatePassword($codeClean, $this->password_reset_code_hash)) {
            return true;
        }

        $this->password_reset_attempts = (int) $this->password_reset_attempts + 1;
        if ($this->password_reset_attempts >= 5) {
            $this->removePasswordResetToken();
            $this->save(false, ['password_reset_token', 'password_reset_code_hash', 'password_reset_expires_at', 'password_reset_attempts']);
        } else {
            $this->save(false, ['password_reset_attempts']);
        }
        return false;
    }

    /**
     * Limpa o token e o código OTP após o uso ou bloqueio por tentativas.
     */
    public function removePasswordResetToken(): void
    {
        $this->password_reset_token = null;
        $this->password_reset_code_hash = null;
        $this->password_reset_expires_at = null;
        $this->password_reset_attempts = 0;
    }
    
    // ===================================================================
    // ✅ FIM: HELPERS DE SENHA E AUTH_KEY
    // ===================================================================


    /**
     * Valida a senha fornecida contra o hash armazenado
     * @param string $senha
     * @return bool
     */
    public function validatePassword($senha)
    {
        return Yii::$app->security->validatePassword($senha, $this->hash_senha);
    }

    public static function findByLogin($login)
    {
        $loginLower = strtolower(trim($login));
        $loginClean = preg_replace('/[^0-9]/', '', $login);

        // Busca por username (case-insensitive), email (case-insensitive) ou CPF (somente números)
        $query = static::find()
            ->where(['LOWER(username)' => $loginLower])
            ->orWhere(['LOWER(email)' => $loginLower]);

        if (!empty($loginClean)) {
            $query->orWhere(['cpf' => $loginClean]);
        }

        $usuario = $query->one();

        if ($usuario) {
            // Converte valores boolean do PostgreSQL após ler do banco
            $usuario->converterBooleanFields();
        }

        return $usuario;
    }

    /**
     * Verifica se o usuário é dono da loja
     * @return bool
     */
    public function isDonoLoja()
    {
        return $this->eh_dono_loja === true;
    }

    /**
     * Relacionamento com o registro de colaborador vinculado (se for colaborador de loja)
     * @return \yii\db\ActiveQuery
     */
    public function getColaborador()
    {
        return $this->hasOne(\app\modules\vendas\models\Colaborador::class, ['prest_usuario_login_id' => 'id']);
    }

    /**
     * Verifica se o usuário é vendedor ambulante ativo
     * @return bool
     */
    public function isVendedorAmbulante()
    {
        if ($this->eh_dono_loja || $this->is_admin) {
            return false;
        }
        $colab = $this->colaborador;
        return $colab && $colab->ativo && $colab->eh_vendedor;
    }

    /**
     * Verifica se o usuário é cobrador de rua ativo
     * @return bool
     */
    public function isCobradorRua()
    {
        if ($this->eh_dono_loja || $this->is_admin) {
            return false;
        }
        $colab = $this->colaborador;
        return $colab && $colab->ativo && $colab->eh_cobrador;
    }

    /**
     * Verifica se o usuário é colaborador híbrido (tanto vende quanto cobra na rua)
     * @return bool
     */
    public function isColaboradorHibrido()
    {
        if ($this->eh_dono_loja || $this->is_admin) {
            return false;
        }
        $colab = $this->colaborador;
        return $colab && $colab->ativo && $colab->eh_vendedor && $colab->eh_cobrador;
    }

    /**
     * Verifica se o usuário é gestor/administrador com acesso à retaguarda prestanista
     * @return bool
     */
    public function isGestorPrestanista()
    {
        if ($this->eh_dono_loja || $this->is_admin) {
            return true;
        }
        $colab = $this->colaborador;
        return $colab && $colab->ativo && $colab->eh_administrador;
    }

    /**
     * Verifica se o usuário está bloqueado
     * @return bool
     */
    public function isBlocked()
    {
        return $this->blocked_at !== null;
    }

    /**
     * Verifica se o usuário está confirmado
     * @return bool
     */
    public function isConfirmed()
    {
        return $this->confirmed_at !== null;
    }

    /**
     * Bloqueia o usuário
     */
    public function bloquear()
    {
        $this->blocked_at = date('Y-m-d H:i:s');
        return $this->save(false);
    }

    /**
     * Desbloqueia o usuário
     */
    public function desbloquear()
    {
        $this->blocked_at = null;
        return $this->save(false);
    }

    /**
     * Confirma o email do usuário
     */
    public function confirmar()
    {
        if ($this->confirmed_at === null) {
            $this->confirmed_at = date('Y-m-d H:i:s');
            return $this->save(false);
        }
        return true;
    }
    
    // ... (Restante do código original de Usuario.php)

    /**
     * ✅ Verifica se o usuário tem API de pagamento habilitada
     */
    public function temApiPagamento()
    {
        return $this->api_de_pagamento === true;
    }

    /**
     * ✅ Verifica se o Mercado Pago está configurado
     */
    public function temMercadoPagoConfigurado()
    {
        return !empty($this->mp_access_token) || !empty($this->mercadopago_access_token);
    }

    /**
     * ✅ Verifica se o Asaas está configurado
     */
    public function temAsaasConfigurado()
    {
        return !empty($this->asaas_api_key);
    }

    /**
     * ✅ Retorna o gateway ativo
     */
    public function getGatewayAtivo()
    {
        if ($this->gateway_pagamento === 'mercadopago' && $this->temMercadoPagoConfigurado()) {
            return 'mercadopago';
        }

        if ($this->gateway_pagamento === 'asaas' && $this->temAsaasConfigurado()) {
            return 'asaas';
        }

        return 'nenhum';
    }

    /**
     * ✅ Verifica se a loja pode utilizar PIX Estático (chave própria da loja sem taxa MP).
     * Regra de negócio:
     * - Se NÃO tem Mercado Pago configurado -> TRUE (livre para usar chave própria)
     * - Se TEM Mercado Pago configurado:
     *   - Só pode usar se pix_estatico_liberado_admin == true
     *   - E a cota não tiver sido esgotada (limite < 0 ou null = ilimitado; limite > 0 = cota máxima)
     */
    public function podeUsarPixEstatico(): bool
    {
        if (!$this->temMercadoPagoConfigurado()) {
            return true;
        }

        if (!$this->pix_estatico_liberado_admin) {
            return false;
        }

        $limite = $this->pix_estatico_limite_vendas !== null ? (int)$this->pix_estatico_limite_vendas : null;
        $realizadas = (int)($this->pix_estatico_vendas_realizadas ?? 0);

        // Se limite for nulo ou -1, é ilimitado
        if ($limite === null || $limite < 0) {
            return true;
        }

        // Se limite for 0, está bloqueado
        if ($limite === 0) {
            return false;
        }

        // Se tem limite numérico fixo (ex: 50, 100, 500)
        return $realizadas < $limite;
    }

    /**
     * ✅ Retorna status estruturado do PIX Estático para frontend e APIs
     */
    public function getStatusPixEstatico(): array
    {
        $temMp = $this->temMercadoPagoConfigurado();
        if (!$temMp) {
            return [
                'bloqueado' => false,
                'motivo' => 'sem_mercado_pago',
                'tem_mp' => false,
                'liberado_admin' => false,
                'esgotado' => false,
                'limite' => null,
                'realizadas' => 0,
                'restantes' => null,
                'ilimitado' => true,
            ];
        }

        $liberado = (bool)$this->pix_estatico_liberado_admin;
        $limite = $this->pix_estatico_limite_vendas !== null ? (int)$this->pix_estatico_limite_vendas : null;
        $realizadas = (int)($this->pix_estatico_vendas_realizadas ?? 0);
        $ilimitado = ($limite === null || $limite < 0);

        $esgotado = false;
        $restantes = null;
        if (!$ilimitado) {
            if ($limite === 0) {
                $esgotado = true;
                $restantes = 0;
            } else {
                $restantes = max(0, $limite - $realizadas);
                if ($restantes <= 0) {
                    $esgotado = true;
                }
            }
        }

        $pode = $liberado && !$esgotado;

        return [
            'bloqueado' => !$pode,
            'motivo' => !$liberado ? 'nao_autorizado_admin' : ($esgotado ? 'cota_esgotada' : 'liberado'),
            'tem_mp' => true,
            'liberado_admin' => $liberado,
            'esgotado' => $esgotado,
            'limite' => $limite,
            'realizadas' => $realizadas,
            'restantes' => $restantes,
            'ilimitado' => $ilimitado,
        ];
    }

    /**
     * ✅ Incrementa de forma atômica o contador de vendas por PIX Estático
     */
    public function incrementarVendaPixEstatico(): bool
    {
        if (!$this->temMercadoPagoConfigurado()) {
            return true;
        }

        try {
            $sql = "UPDATE {{%prest_usuarios}} 
                    SET pix_estatico_vendas_realizadas = COALESCE(pix_estatico_vendas_realizadas, 0) + 1,
                        data_atualizacao = NOW()
                    WHERE id = :id::uuid";
            Yii::$app->db->createCommand($sql, [':id' => $this->id])->execute();
            $this->refresh();
            return true;
        } catch (\Exception $e) {
            Yii::error("Erro ao incrementar venda PIX estático para usuário {$this->id}: " . $e->getMessage(), __METHOD__);
            return false;
        }
    }

    /**
     * ✅ Configura cota pelo SaaS Admin
     */
    public function configurarCotaPixEstatico(bool $liberado, ?int $limite, bool $zerarContador = false): bool
    {
        $this->pix_estatico_liberado_admin = $liberado;
        $this->pix_estatico_limite_vendas = $limite;
        if ($zerarContador) {
            $this->pix_estatico_vendas_realizadas = 0;
        }
        return $this->save(false, ['pix_estatico_liberado_admin', 'pix_estatico_limite_vendas', 'pix_estatico_vendas_realizadas', 'data_atualizacao']);
    }

    /**
     * Retorna primeiro nome
     * @return string
     */
    public function getPrimeiroNome()
    {
        $palavras = explode(' ', trim($this->nome));
        return $palavras[0] ?? '';
    }

    public function getIniciais()
    {
        $palavras = explode(' ', trim($this->nome));
        $iniciais = '';

        if (isset($palavras[0])) {
            $iniciais .= mb_substr($palavras[0], 0, 1);
        }

        if (count($palavras) > 1) {
            $iniciais .= mb_substr(end($palavras), 0, 1);
        }

        return strtoupper($iniciais);
    }
    /**
     * Gets query for [[Modulos]].
     */
    public function getModulos()
    {
        return $this->hasMany(Modulo::class, ['id' => 'modulo_id'])->viaTable('sis_usuario_modulos', ['usuario_id' => 'id']);
    }

    // ... (Restante das relações ...Query(get_called_class());
    public function getPrestCarteiraCobrancas()
    {
        return $this->hasMany(CarteiraCobranca::class, ['usuario_id' => 'id']);
    }

    public function getPrestCategorias()
    {
        return $this->hasMany(Categoria::class, ['usuario_id' => 'id']);
    }

    public function getPrestClientes()
    {
        return $this->hasMany(Clientes::class, ['usuario_id' => 'id']);
    }

    public function getPrestColaboradores()
    {
        return $this->hasMany(Colaborador::class, ['usuario_id' => 'id']);
    }

    public function getPrestComissoes()
    {
        return $this->hasMany(Comissao::class, ['usuario_id' => 'id']);
    }

    public function getPrestConfiguracoes()
    {
        return $this->hasOne(Configuracao::class, ['usuario_id' => 'id']);
    }

    public function getPrestEstoqueMovimentacoes()
    {
        return $this->hasMany(EstoqueMovimentacoes::class, ['usuario_id' => 'id']);
    }

    public function getPrestFormasPagamentos()
    {
        return $this->hasMany(FormaPagamento::class, ['usuario_id' => 'id']);
    }

    public function getPrestHistoricoCobrancas()
    {
        return $this->hasMany(HistoricoCobranca::class, ['usuario_id' => 'id']);
    }

    public function getPrestOrcamentos()
    {
        return $this->hasMany(Orcamento::class, ['usuario_id' => 'id']);
    }

    public function getPrestParcelas()
    {
        return $this->hasMany(Parcela::class, ['usuario_id' => 'id']);
    }

    public function getPrestPeriodosCobrancas()
    {
        return $this->hasMany(PeriodosCobranca::class, ['usuario_id' => 'id']);
    }

    public function getPrestProdutos()
    {
        return $this->hasMany(Produto::class, ['usuario_id' => 'id']);
    }

    public function getPrestRegioes()
    {
        return $this->hasMany(Regioes::class, ['usuario_id' => 'id']);
    }

    public function getPrestRegrasParcelamentos()
    {
        return $this->hasMany(RegraParcelamento::class, ['usuario_id' => 'id']);
    }

    public function getPrestRotasCobrancas()
    {
        return $this->hasMany(RotaCobranca::class, ['usuario_id' => 'id']);
    }

    public function getPrestVendas()
    {
        return $this->hasMany(Venda::class, ['usuario_id' => 'id']);
    }

    public function getPrestVendedores()
    {
        return $this->hasMany(Vendedor::class, ['usuario_id' => 'id']);
    }

    public function getSisAssinaturas()
    {
        return $this->hasMany(Assinaturas::class, ['usuario_id' => 'id']);
    }

    public function getSisPagamentos()
    {
        return $this->hasMany(Pagamentos::class, ['usuario_id' => 'id']);
    }

    public function getSisUsuarioModulos()
    {
        return $this->hasMany(UsuarioModulo::class, ['usuario_id' => 'id']);
    }


    /**
     * Getter mágico para compatibilidade com $usuario->nome_loja
     */
    public function getNomeLoja(): string
    {
        $lojaConfig = \app\modules\vendas\models\LojaConfiguracao::findOne(['usuario_id' => $this->getTenantId()]);
        if ($lojaConfig && !empty($lojaConfig->nome_fantasia)) {
            return $lojaConfig->nome_fantasia;
        }
        if ($lojaConfig && !empty($lojaConfig->nome_loja)) {
            return $lojaConfig->nome_loja;
        }
        return $this->nome ?? 'Minha Loja';
    }

    /**
     * Getter mágico para compatibilidade com $usuario->slug
     */
    public function getSlug(): string
    {
        if (!empty($this->catalogo_path)) {
            return $this->catalogo_path;
        }
        if (!empty($this->username)) {
            return $this->username;
        }
        return (string)$this->id;
    }

    /**
     * Getter mágico para compatibilidade com $usuario->nome_fantasia
     */
    public function getNomeFantasia(): string
    {
        $lojaConfig = \app\modules\vendas\models\LojaConfiguracao::findOne(['usuario_id' => $this->getTenantId()]);
        if ($lojaConfig && !empty($lojaConfig->nome_fantasia)) {
            return $lojaConfig->nome_fantasia;
        }
        if ($lojaConfig && !empty($lojaConfig->nome_loja)) {
            return $lojaConfig->nome_loja;
        }
        return $this->nome ?? 'Loja';
    }

    /**
     * Getter mágico para compatibilidade com $usuario->razao_social
     */
    public function getRazaoSocial(): string
    {
        $lojaConfig = \app\modules\vendas\models\LojaConfiguracao::findOne(['usuario_id' => $this->getTenantId()]);
        if ($lojaConfig && !empty($lojaConfig->razao_social)) {
            return $lojaConfig->razao_social;
        }
        return $this->getNomeLoja();
    }

    /**
     * {@inheritdoc}
     */
    public static function find()
    {
        return new \app\modules\vendas\query\UsuariosQuery(get_called_class());
    }
}
