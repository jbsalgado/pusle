<?php

use yii\helpers\Html;

/* @var $this yii\web\View */
/* @var $usuario app\models\Usuario */
/* @var $resetLink string */
/* @var $nomeEmpresa string */
?>
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; color: #333; max-width: 560px; margin: 0 auto; padding: 24px;">
    <h2 style="color: #667eea; margin-top: 0;"><?= Html::encode($nomeEmpresa) ?></h2>
    <p>Olá, <strong><?= Html::encode($usuario->nome) ?></strong>,</p>
    <p>Recebemos uma solicitação para redefinir a sua senha de acesso.</p>
    <p style="margin: 24px 0;">
        <a href="<?= Html::encode($resetLink) ?>"
           style="display: inline-block; padding: 12px 24px; background: #667eea; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: bold;">
            Redefinir minha senha
        </a>
    </p>
    <p style="font-size: 13px; color: #666;">
        Se o botão não funcionar, copie e cole este endereço no navegador:<br>
        <a href="<?= Html::encode($resetLink) ?>" style="color: #667eea; word-break: break-all;"><?= Html::encode($resetLink) ?></a>
    </p>
    <p style="font-size: 13px; color: #666;">
        Este link é válido por <strong>1 hora</strong>. Caso você não tenha solicitado a alteração, ignore este e-mail.
    </p>
</div>
