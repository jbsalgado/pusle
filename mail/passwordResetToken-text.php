<?php

/* @var $this yii\web\View */
/* @var $usuario app\models\Usuario */
/* @var $resetLink string */
/* @var $nomeEmpresa string */
?>
<?= $nomeEmpresa ?>

Olá, <?= $usuario->nome ?>,

Recebemos uma solicitação para redefinir a sua senha de acesso.
Acesse o link abaixo para cadastrar uma nova senha (válido por 1 hora):

<?= $resetLink ?>

Caso você não tenha solicitado a alteração, ignore este e-mail.
