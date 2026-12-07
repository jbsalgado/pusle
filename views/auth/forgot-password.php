<?php
/**
 * View: Esqueci minha senha (WhatsApp OTP ou E-mail)
 * Localização: app/views/auth/forgot-password.php
 */

use yii\helpers\Html;
use yii\bootstrap\ActiveForm;

/* @var $this yii\web\View */
/* @var $model app\models\ForgotPasswordForm */
/* @var $dadosEmpresa array */
/* @var $whatsappDisponivel bool */

$this->title = 'Recuperar Senha - ' . ($dadosEmpresa['nome_loja'] ?? 'Pulse');
$loginRoute = ['auth/login'];
$verifyRoute = ['auth/verify-code'];
if (!empty($model->loja)) {
    $loginRoute['loja'] = $model->loja;
    $verifyRoute['loja'] = $model->loja;
}
?>

<div class="auth-login" style="min-height: 100vh; display: flex; align-items: center; justify-content: center; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); padding: 20px;">
    <div style="background: white; border-radius: 20px; box-shadow: 0 20px 60px rgba(0,0,0,0.3); max-width: 450px; width: 100%; padding: 50px 40px;">
        <div style="text-align: center; margin-bottom: 30px; display: flex; flex-direction: column; align-items: center;">
            <?php if (!empty($dadosEmpresa['logo_path'])): ?>
                <?php
                $logoUrl = ltrim(trim($dadosEmpresa['logo_path']), '/');
                if (!preg_match('/^https?:\/\//', $logoUrl)) {
                    $logoUrl = Yii::getAlias('@web') . '/' . $logoUrl;
                }
                ?>
                <img src="<?= Html::encode($logoUrl) ?>"
                     alt="Logo"
                     style="max-height: 90px; max-width: 220px; margin: 0 auto 12px auto; object-fit: contain; display: block;"
                     onerror="this.style.display='none';">
            <?php endif; ?>
            <h1 style="margin: 0 0 8px 0; font-size: 28px; color: #667eea; text-align: center;">
                <?= Html::encode($dadosEmpresa['nome_loja'] ?? 'THAUSZ-PULSE') ?>
            </h1>
            <p style="margin: 0; color: #666; font-size: 15px; text-align: center;">
                Informe seu CPF ou E-mail cadastrado para receber as instruções de redefinição.
            </p>
        </div>

        <?php if (Yii::$app->session->hasFlash('success')): ?>
            <div style="background: #d4edda; border: 1px solid #c3e6cb; color: #155724; padding: 15px; border-radius: 8px; margin-bottom: 20px;">
                <?= Yii::$app->session->getFlash('success') ?>
            </div>
        <?php endif; ?>

        <?php if (Yii::$app->session->hasFlash('error')): ?>
            <div style="background: #f8d7da; border: 1px solid #f5c6cb; color: #721c24; padding: 15px; border-radius: 8px; margin-bottom: 20px;">
                <?= Yii::$app->session->getFlash('error') ?>
            </div>
        <?php endif; ?>

        <?php $form = ActiveForm::begin([
            'id' => 'forgot-password-form',
            'fieldConfig' => [
                'template' => "{label}\n{input}\n{error}",
                'labelOptions' => ['style' => 'display: block; margin-bottom: 8px; color: #333; font-weight: 500;'],
                'inputOptions' => ['style' => 'width: 100%; padding: 15px; border: 2px solid #e0e0e0; border-radius: 8px; font-size: 16px;'],
                'errorOptions' => ['style' => 'color: #dc3545; font-size: 14px; margin-top: 5px;'],
            ],
        ]); ?>

        <?= $form->field($model, 'loja')->hiddenInput()->label(false) ?>

        <div style="margin-bottom: 20px;">
            <?= $form->field($model, 'login')->textInput([
                'placeholder' => 'Digite seu CPF ou E-mail',
                'autofocus' => true,
            ])->label('CPF ou E-mail') ?>
        </div>

        <div style="margin-bottom: 25px;">
            <?= $form->field($model, 'canal')->radioList([
                'whatsapp' => 'WhatsApp cadastrado (código de 6 dígitos + link)' . (!empty($whatsappDisponivel) ? '' : ' — indisponível no momento'),
                'email' => 'E-mail cadastrado (link de redefinição)',
            ], [
                'item' => function ($index, $label, $name, $checked, $value) {
                    $checkedAttr = $checked ? 'checked' : '';
                    return '<label style="display: flex; align-items: center; gap: 10px; padding: 10px 12px; border: 1px solid #e0e0e0; border-radius: 8px; margin-bottom: 8px; cursor: pointer; font-weight: 400; color: #333;">'
                        . '<input type="radio" name="' . Html::encode($name) . '" value="' . Html::encode($value) . '" ' . $checkedAttr . ' style="width: auto;">'
                        . '<span>' . Html::encode($label) . '</span>'
                        . '</label>';
                },
            ])->label('Receber código/link por:') ?>
        </div>

        <div style="margin-bottom: 20px;">
            <?= Html::submitButton('Enviar código / link', [
                'style' => 'width: 100%; padding: 15px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; border: none; border-radius: 8px; font-size: 17px; font-weight: bold; cursor: pointer;',
            ]) ?>
        </div>

        <?php ActiveForm::end(); ?>

        <div style="text-align: center; margin-top: 20px; padding-top: 20px; border-top: 1px solid #e0e0e0; display: flex; flex-direction: column; gap: 10px;">
            <?= Html::a('Já tenho um código recebido no WhatsApp', $verifyRoute, ['style' => 'color: #28a745; text-decoration: none; font-weight: 600;']) ?>
            <?= Html::a('Voltar para o login', $loginRoute, ['style' => 'color: #667eea; text-decoration: none; font-weight: 500;']) ?>
        </div>
    </div>
</div>

<style>
body {
    margin: 0;
    padding: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
}
.auth-login input[type="text"]:focus {
    outline: none;
    border-color: #667eea !important;
}
.auth-login .has-error input[type="text"] {
    border-color: #dc3545 !important;
}
</style>
