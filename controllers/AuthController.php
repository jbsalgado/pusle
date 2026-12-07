<?php

namespace app\controllers;

use Yii;
use yii\web\Controller;
use app\models\LoginForm;
use app\modules\vendas\models\Configuracao;

class AuthController extends Controller
{
    public $layout = false; // Sem layout para a página de login

    /**
     * Action de login
     * @return string|\yii\web\Response
     */
    public function actionLogin()
    {
        $model = new LoginForm();
        $model->loja = Yii::$app->request->get('loja');

        // Carrega dados da empresa (tenta buscar de um usuário padrão ou usa valores padrão)
        $dadosEmpresa = $this->carregarDadosEmpresa();

        // Processa o formulário de login se for POST
        if ($model->load(Yii::$app->request->post())) {
            // Garante que o parâmetro loja da URL seja mantido se não veio no POST
            if (empty($model->loja) && Yii::$app->request->get('loja')) {
                $model->loja = Yii::$app->request->get('loja');
            }

            if ($model->login()) {
                $redirectUrl = Yii::$app->request->get('redirect_url');

                if ($redirectUrl) {
                    // Se houver uma URL de redirecionamento (ex: vindo do PWA),
                    // gera um token JWT e anexa à URL
                    $usuario = Yii::$app->user->identity;
                    $token = $usuario->generateJwt();

                    // Verifica se a URL já tem parâmetros
                    $separator = (strpos($redirectUrl, '?') === false) ? '?' : '&';
                    return $this->redirect($redirectUrl . $separator . 'token=' . $token);
                }

                // Após login bem-sucedido, verifica o tipo de usuário
                $usuario = Yii::$app->user->identity;
                $isAdminOrigin = Yii::$app->request->get('admin') == '1';
                
                // Se veio do portal admin ou for apenas Gestor do SaaS
                if ($usuario->is_admin && ($isAdminOrigin || !$usuario->eh_dono_loja)) {
                    return $this->redirect(['/admin/financeiro/index']);
                }

                // Redirecionamento Inteligente para Colaboradores de Campo do Módulo Prestanista
                if (!$usuario->eh_dono_loja && !$usuario->is_admin) {
                    if ($usuario->isColaboradorHibrido()) {
                        return $this->redirect(['/prestanista/campo/index']);
                    }
                    if ($usuario->isCobradorRua()) {
                        return $this->redirect(['/prestanista/cobrador/index']);
                    }
                    if ($usuario->isVendedorAmbulante()) {
                        return $this->redirect(['/prestanista/vendedor/index']);
                    }
                }

                // Caso contrário (Dono de Loja ou Colaborador de retaguarda), vai para o painel de vendas
                return $this->redirect(['/vendas/inicio']);
            }
        }

        $model->senha = '';
        // Sempre exibe a página de login, mesmo se o usuário já estiver logado
        // (útil para logout ou trocar de conta)
        return $this->render('@app/views/auth/login', [
            'model' => $model,
            'dadosEmpresa' => $dadosEmpresa,
        ]);
    }

    /**
     * Action de logout
     * @return \yii\web\Response
     */
    public function actionLogout()
    {
        Yii::$app->user->logout();
        return $this->goHome();
    }

    /**
     * Action de cadastro (Signup)
     * @return string|\yii\web\Response
     */
    public function actionSignup()
    {
        $model = new \app\models\SignupForm();

        // Carrega dados da empresa (para layout)
        $dadosEmpresa = $this->carregarDadosEmpresa();

        if ($model->load(Yii::$app->request->post())) {
            if ($user = $model->signup()) {
                if (Yii::$app->getUser()->login($user)) {
                    // Redireciona para a página inicial após cadastro e login
                    return $this->redirect(['/vendas/inicio']);
                }
            }
        }

        return $this->render('@app/views/auth/signup', [
            'model' => $model,
            'dadosEmpresa' => $dadosEmpresa,
        ]);
    }

    /**
     * Solicitação de redefinição de senha (via WhatsApp Bridge ou E-mail).
     * @return string|\yii\web\Response
     */
    public function actionForgotPassword()
    {
        $model = new \app\models\ForgotPasswordForm();
        $model->loja = Yii::$app->request->get('loja');
        $whatsappDisponivel = \app\models\ForgotPasswordForm::hasWhatsappBridgeDisponivel();
        $model->canal = $whatsappDisponivel ? 'whatsapp' : 'email';
        $dadosEmpresa = $this->carregarDadosEmpresa();

        if ($model->load(Yii::$app->request->post())) {
            $res = $model->enviar($dadosEmpresa['nome_loja'] ?? null);
            if (!empty($res['success'])) {
                if ($res['canal'] === 'whatsapp') {
                    Yii::$app->session->setFlash('reset_login_prefill', $model->login);
                    Yii::$app->session->setFlash(
                        'success',
                        'Se existir uma conta correspondente com WhatsApp cadastrado, enviamos o código de 6 dígitos e o link de redefinição.'
                    );
                    $verifyRoute = ['auth/verify-code'];
                    if (!empty($model->loja)) {
                        $verifyRoute['loja'] = $model->loja;
                    }
                    return $this->redirect($verifyRoute);
                }

                Yii::$app->session->setFlash(
                    'success',
                    'Se existir uma conta correspondente com e-mail cadastrado, enviamos as instruções para redefinir sua senha.'
                );
                $redirectRoute = ['auth/forgot-password'];
                if (!empty($model->loja)) {
                    $redirectRoute['loja'] = $model->loja;
                }
                return $this->redirect($redirectRoute);
            }

            Yii::$app->session->setFlash(
                'error',
                $res['message'] ?? 'Não foi possível enviar as instruções de redefinição no momento.'
            );
        }

        return $this->render('@app/views/auth/forgot-password', [
            'model' => $model,
            'dadosEmpresa' => $dadosEmpresa,
            'whatsappDisponivel' => $whatsappDisponivel,
        ]);
    }

    /**
     * Validação do código OTP de 6 dígitos recebido via WhatsApp e definição de nova senha.
     * @return string|\yii\web\Response
     */
    public function actionVerifyCode()
    {
        $model = new \app\models\VerifyResetCodeForm();
        $model->loja = Yii::$app->request->get('loja');
        $prefill = Yii::$app->session->getFlash('reset_login_prefill');
        if (!empty($prefill) && empty($model->login)) {
            $model->login = $prefill;
        }
        $dadosEmpresa = $this->carregarDadosEmpresa();

        if ($model->load(Yii::$app->request->post()) && $model->resetWithCode()) {
            Yii::$app->session->setFlash('success', 'Senha redefinida com sucesso! Faça login com sua nova senha.');
            $loginRoute = ['auth/login'];
            if (!empty($model->loja)) {
                $loginRoute['loja'] = $model->loja;
            }
            return $this->redirect($loginRoute);
        }

        return $this->render('@app/views/auth/verify-code', [
            'model' => $model,
            'dadosEmpresa' => $dadosEmpresa,
        ]);
    }

    /**
     * Redefinição de senha via token enviado por e-mail.
     * @param string|null $token
     * @return string|\yii\web\Response
     */
    public function actionResetPassword($token = null)
    {
        $loja = Yii::$app->request->get('loja');
        $dadosEmpresa = $this->carregarDadosEmpresa();

        try {
            $model = new \app\models\ResetPasswordForm($token);
        } catch (\yii\base\InvalidArgumentException $e) {
            return $this->render('@app/views/auth/reset-password', [
                'model' => null,
                'dadosEmpresa' => $dadosEmpresa,
                'tokenInvalido' => true,
                'loja' => $loja,
            ]);
        }

        if ($model->load(Yii::$app->request->post()) && $model->resetPassword()) {
            Yii::$app->session->setFlash('success', 'Senha redefinida com sucesso! Faça login com sua nova senha.');
            $loginRoute = ['auth/login'];
            if (!empty($loja)) {
                $loginRoute['loja'] = $loja;
            }
            return $this->redirect($loginRoute);
        }

        return $this->render('@app/views/auth/reset-password', [
            'model' => $model,
            'dadosEmpresa' => $dadosEmpresa,
            'tokenInvalido' => false,
            'loja' => $loja,
        ]);
    }

    /**
     * Carrega dados da empresa para exibir no login.
     * Se houver ?loja=<slug> na URL, prioriza os dados daquela loja.
     * @return array
     */
    protected function carregarDadosEmpresa()
    {
        try {
            // 1. Verifica se há slug de loja na URL (?loja=meu-slug)
            $slug = Yii::$app->request->get('loja');

            if ($slug) {
                // Busca a loja pelo catalogo_path (slug)
                $usuario = \app\models\Usuario::find()
                    ->where(['catalogo_path' => $slug, 'eh_dono_loja' => true])
                    ->one();

                if ($usuario) {
                    $lojaConfig = \app\modules\vendas\models\LojaConfiguracao::findOne(['usuario_id' => $usuario->id]);
                    $nomeLoja   = $lojaConfig->nome_loja ?? $usuario->nome ?? 'Loja';
                    $logoPath   = $lojaConfig->logo_path ?? $usuario->logo_path ?? '';

                    return [
                        'nome_loja' => $nomeLoja,
                        'logo_path' => $logoPath,
                        'slug'      => $slug,
                    ];
                }
            }

            // 2. Fallback: primeira configuração disponível (comportamento anterior)
            $config = \app\modules\vendas\models\Configuracao::find()->one();

            if ($config) {
                return [
                    'nome_loja' => $config->nome_loja ?? 'THAUSZ-PULSE',
                    'logo_path' => $config->logo_path ?? '',
                    'slug'      => null,
                ];
            }

            // 3. Último fallback: primeiro usuário cadastrado
            $usuario = \app\models\Usuario::find()->one();

            if ($usuario) {
                return [
                    'nome_loja' => $usuario->nome ?? 'THAUSZ-PULSE',
                    'logo_path' => $usuario->logo_path ?? '',
                    'slug'      => null,
                ];
            }

            return [
                'nome_loja' => 'THAUSZ-PULSE',
                'logo_path' => '',
                'slug'      => null,
            ];

        } catch (\Exception $e) {
            Yii::warning('Erro ao carregar dados da empresa: ' . $e->getMessage(), __METHOD__);
            return [
                'nome_loja' => 'THAUSZ-PULSE',
                'logo_path' => '',
                'slug'      => null,
            ];
        }
    }
}
