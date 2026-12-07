<?php

namespace app\models;

use Yii;
use yii\base\Model;

/**
 * Formulário de solicitação de redefinição de senha (aceita CPF, E-mail ou username).
 */
class ForgotPasswordForm extends Model
{
    public $login;
    public $loja;

    public function rules()
    {
        return [
            [['login', 'loja'], 'trim'],
            ['login', 'required', 'message' => 'Informe seu CPF ou E-mail.'],
            [['login', 'loja'], 'string', 'max' => 120],
        ];
    }

    public function attributeLabels()
    {
        return [
            'login' => 'CPF ou E-mail',
            'loja' => 'Loja',
        ];
    }

    /**
     * Localiza o usuário, gera o token (respeitando cooldown) e envia o e-mail de redefinição.
     * Retorna sempre true quando a entrada é válida para não vazar quais contas existem,
     * mas registra erro em log caso o SMTP falhe.
     */
    public function sendEmail(?string $nomeEmpresa = null): bool
    {
        if (!$this->validate()) {
            return false;
        }

        $usuario = Usuario::findByLogin($this->login);
        if (!$usuario || $usuario->isBlocked() || empty($usuario->email)) {
            return true;
        }

        if ($usuario->isRecentlyRequestedPasswordReset()) {
            return true;
        }

        $usuario->generatePasswordResetToken(3600);
        if (!$usuario->save(false, ['password_reset_token', 'password_reset_expires_at'])) {
            Yii::error('Falha ao salvar token de redefinição de senha para usuário ' . $usuario->id, __METHOD__);
            return false;
        }

        $resetParams = ['auth/reset-password', 'token' => $usuario->password_reset_token];
        if (!empty($this->loja)) {
            $resetParams['loja'] = $this->loja;
        }
        $resetLink = Yii::$app->urlManager->createAbsoluteUrl($resetParams);

        $fromEmail = $_ENV['SMTP_FROM_EMAIL']
            ?? $_ENV['SMTP_USERNAME']
            ?? Yii::$app->params['senderEmail']
            ?? 'only.code.cru@gmail.com';
        $fromName = $nomeEmpresa ?: (Yii::$app->params['senderName'] ?? 'Pulse Gestão');

        try {
            $sent = Yii::$app->mailer
                ->compose(
                    ['html' => 'passwordResetToken-html', 'text' => 'passwordResetToken-text'],
                    [
                        'usuario' => $usuario,
                        'resetLink' => $resetLink,
                        'nomeEmpresa' => $fromName,
                    ]
                )
                ->setFrom([$fromEmail => $fromName])
                ->setTo($usuario->email)
                ->setSubject("Redefinição de senha - {$fromName}")
                ->send();

            if (!$sent) {
                Yii::error("Mailer retornou false ao enviar redefinição para {$usuario->email}", __METHOD__);
            }
            return (bool) $sent;
        } catch (\Throwable $e) {
            Yii::error("Erro ao enviar e-mail de redefinição para {$usuario->email}: " . $e->getMessage(), __METHOD__);
            return false;
        }
    }
}
