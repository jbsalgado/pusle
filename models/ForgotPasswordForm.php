<?php

namespace app\models;

use Yii;
use yii\base\Model;
use app\modules\vendas\models\BridgeWhatsappLoja;
use app\modules\vendas\models\Colaborador;
use app\modules\vendas\services\BridgeWhatsappService;

/**
 * Formulário de solicitação de redefinição de senha via WhatsApp (código OTP + link) ou E-mail.
 */
class ForgotPasswordForm extends Model
{
    public $login;
    public $loja;
    public $canal = 'whatsapp';

    public function rules()
    {
        return [
            [['login', 'loja', 'canal'], 'trim'],
            ['login', 'required', 'message' => 'Informe seu CPF ou E-mail.'],
            [['login', 'loja'], 'string', 'max' => 120],
            ['canal', 'in', 'range' => ['whatsapp', 'email']],
            ['canal', 'default', 'value' => 'whatsapp'],
        ];
    }

    public function attributeLabels()
    {
        return [
            'login' => 'CPF ou E-mail',
            'loja' => 'Loja',
            'canal' => 'Como deseja receber?',
        ];
    }

    /**
     * Verifica se existe ao menos uma conexão Bridge WhatsApp ativa na instância.
     */
    public static function hasWhatsappBridgeDisponivel(): bool
    {
        return BridgeWhatsappLoja::find()
            ->where(['status_conexao' => BridgeWhatsappLoja::STATUS_CONNECTED])
            ->exists();
    }

    /**
     * Processa o envio pelo canal escolhido (WhatsApp ou E-mail).
     * @return array ['success' => bool, 'canal' => string, 'message' => ?string]
     */
    public function enviar(?string $nomeEmpresa = null): array
    {
        if (!$this->validate()) {
            return ['success' => false, 'canal' => $this->canal, 'message' => 'Verifique os dados informados.'];
        }

        if ($this->canal === 'whatsapp') {
            return $this->enviarWhatsapp($nomeEmpresa);
        }

        $ok = $this->sendEmail($nomeEmpresa);
        return [
            'success' => $ok,
            'canal' => 'email',
            'message' => $ok ? null : 'Não foi possível enviar o e-mail de redefinição no momento. Tente via WhatsApp ou contate o administrador.',
        ];
    }

    /**
     * Envia código de 6 dígitos + link de redefinição pelo WhatsApp Bridge da loja.
     */
    public function enviarWhatsapp(?string $nomeEmpresa = null): array
    {
        $bridgePadrao = BridgeWhatsappLoja::find()
            ->where(['status_conexao' => BridgeWhatsappLoja::STATUS_CONNECTED])
            ->orderBy(['ultimo_heartbeat' => SORT_DESC])
            ->one();

        if (!$bridgePadrao) {
            return [
                'success' => false,
                'canal' => 'whatsapp',
                'message' => 'O WhatsApp da loja não está conectado no momento. Tente por E-mail ou contate o administrador.',
            ];
        }

        $usuario = Usuario::findByLogin($this->login);
        if (!$usuario || $usuario->isBlocked() || empty($usuario->telefone)) {
            return ['success' => true, 'canal' => 'whatsapp', 'message' => null];
        }

        $ttl = 900; // 15 minutos
        if ($usuario->isRecentlyRequestedPasswordReset(120, $ttl)) {
            return ['success' => true, 'canal' => 'whatsapp', 'message' => null];
        }

        // Prioriza a conexão Bridge da própria loja do usuário; se offline, usa a conexão ativa da instância
        $lojaBridgeUsuarioId = $this->resolverLojaBridgeUsuarioId($usuario);
        $bridgeLoja = $lojaBridgeUsuarioId
            ? BridgeWhatsappLoja::findOne([
                'usuario_id' => $lojaBridgeUsuarioId,
                'status_conexao' => BridgeWhatsappLoja::STATUS_CONNECTED,
            ])
            : null;
        $bridgeLoja = $bridgeLoja ?: $bridgePadrao;

        $telefone = preg_replace('/\D/', '', (string) $usuario->telefone);
        if (strlen($telefone) === 10 || strlen($telefone) === 11) {
            $telefone = '55' . $telefone;
        }
        if (strlen($telefone) < 12) {
            return ['success' => true, 'canal' => 'whatsapp', 'message' => null];
        }

        $codigo = $usuario->generatePasswordResetOtp($ttl);
        if (!$usuario->save(false, ['password_reset_token', 'password_reset_code_hash', 'password_reset_expires_at', 'password_reset_attempts'])) {
            Yii::error('Falha ao salvar OTP de redefinição para usuário ' . $usuario->id, __METHOD__);
            return ['success' => false, 'canal' => 'whatsapp', 'message' => 'Erro interno ao gerar código. Tente novamente.'];
        }

        $resetParams = ['auth/reset-password', 'token' => $usuario->password_reset_token];
        if (!empty($this->loja)) {
            $resetParams['loja'] = $this->loja;
        }
        $resetLink = Yii::$app->urlManager->createAbsoluteUrl($resetParams);
        $tituloLoja = $nomeEmpresa ?: 'Pulse Gestão';

        $mensagem = "*{$tituloLoja}* - Redefinição de Senha\n\n"
            . "Olá, *{$usuario->nome}*!\n"
            . "Seu código de verificação é: *{$codigo}*\n\n"
            . "Ou acesse diretamente pelo link (válido por 15 minutos):\n"
            . "{$resetLink}\n\n"
            . "_Se você não solicitou esta alteração, ignore esta mensagem._";

        $res = BridgeWhatsappService::enfileirarMensagem($bridgeLoja->usuario_id, $telefone, $mensagem);
        if (empty($res['success'])) {
            Yii::error('Falha ao enfileirar OTP WhatsApp: ' . ($res['message'] ?? 'erro desconhecido'), __METHOD__);
            return ['success' => false, 'canal' => 'whatsapp', 'message' => 'Não foi possível enfileirar a mensagem no WhatsApp. Tente novamente.'];
        }

        return ['success' => true, 'canal' => 'whatsapp', 'message' => null];
    }

    private function resolverLojaBridgeUsuarioId(Usuario $usuario): ?string
    {
        if ($usuario->eh_dono_loja) {
            return $usuario->id;
        }

        $colaborador = Colaborador::find()
            ->where(['prest_usuario_login_id' => $usuario->id, 'ativo' => true])
            ->one();

        return $colaborador ? $colaborador->usuario_id : null;
    }

    /**
     * Envia o link de redefinição por e-mail.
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
