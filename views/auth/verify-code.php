<?php
/**
 * View: Validar código OTP do WhatsApp e definir nova senha
 * Localização: app/views/auth/verify-code.php
 */

use yii\helpers\Html;
use yii\bootstrap\ActiveForm;

/* @var $this yii\web\View */
/* @var $model app\models\VerifyResetCodeForm */
/* @var $dadosEmpresa array */

$this->title = 'Confirmar Código - ' . ($dadosEmpresa['nome_loja'] ?? 'Pulse');
$forgotRoute = ['auth/forgot-password'];
$loginRoute = ['auth/login'];
if (!empty($model->loja)) {
    $forgotRoute['loja'] = $model->loja;
    $loginRoute['loja'] = $model->loja;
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
                Digite o código de 6 dígitos enviado no seu WhatsApp e escolha sua nova senha.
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
            'id' => 'verify-reset-code-form',
            'fieldConfig' => [
                'template' => "{label}\n{input}\n{error}",
                'labelOptions' => ['style' => 'display: block; margin-bottom: 8px; color: #333; font-weight: 500;'],
                'inputOptions' => ['style' => 'width: 100%; padding: 15px; border: 2px solid #e0e0e0; border-radius: 8px; font-size: 16px;'],
                'errorOptions' => ['style' => 'color: #dc3545; font-size: 14px; margin-top: 5px;'],
            ],
        ]); ?>

        <?= $form->field($model, 'loja')->hiddenInput()->label(false) ?>

        <div style="margin-bottom: 18px;">
            <?= $form->field($model, 'login')->textInput([
                'placeholder' => 'Digite seu CPF ou E-mail',
            ]) ?>
        </div>

        <div style="margin-bottom: 18px;">
            <?= $form->field($model, 'codigo')->textInput([
                'placeholder' => '000000',
                'maxlength' => 6,
                'inputmode' => 'numeric',
                'autofocus' => true,
                'style' => 'width: 100%; padding: 15px; border: 2px solid #e0e0e0; border-radius: 8px; font-size: 22px; letter-spacing: 6px; text-align: center; font-weight: bold;',
            ]) ?>
        </div>

        <div style="margin-bottom: 18px;">
            <?= $form->field($model, 'senha')->passwordInput([
                'placeholder' => 'Mínimo de 6 caracteres',
            ]) ?>
        </div>

        <div style="margin-bottom: 25px;">
            <?= $form->field($model, 'confirmar_senha')->passwordInput([
                'placeholder' => 'Repita a nova senha',
            ]) ?>
        </div>

        <div style="margin-bottom: 20px;">
            <?= Html::submitButton('Confirmar código e salvar senha', [
                'style' => 'width: 100%; padding: 15px; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; border: none; border-radius: 8px; font-size: 17px; font-weight: bold; cursor: pointer;',
            ]) ?>
        </div>

        <?php ActiveForm::end(); ?>

        <div style="text-align: center; margin-top: 20px; padding-top: 20px; border-top: 1px solid #e0e0e0; display: flex; flex-direction: column; gap: 10px;">
            <?= Html::a('Solicitar novo código', $forgotRoute, ['style' => 'color: #667eea; text-decoration: none; font-weight: 500;']) ?>
            <?= Html::a('Voltar para o login', $loginRoute, ['style' => 'color: #666; text-decoration: none;']) ?>
        </div>
    </div>
</div>

<style>
body {
    margin: 0;
    padding: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
}
.auth-login input:focus {
    outline: none;
    border-color: #667eea !important;
}
.auth-login .has-error input {
    border-color: #dc3545 !important;
}
</style>
