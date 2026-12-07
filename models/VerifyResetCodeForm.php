<?php

namespace app\models;

use yii\base\Model;

/**
 * Formulário de validação do código OTP recebido via WhatsApp + definição da nova senha.
 */
class VerifyResetCodeForm extends Model
{
    public $login;
    public $codigo;
    public $senha;
    public $confirmar_senha;
    public $loja;

    public function rules()
    {
        return [
            [['login', 'codigo', 'loja'], 'trim'],
            [['login', 'codigo', 'senha', 'confirmar_senha'], 'required', 'message' => 'Este campo é obrigatório.'],
            ['codigo', 'match', 'pattern' => '/^\d{6}$/', 'message' => 'Informe o código numérico de 6 dígitos.'],
            ['senha', 'string', 'min' => 6, 'tooShort' => 'A senha deve ter pelo menos 6 caracteres.'],
            ['confirmar_senha', 'compare', 'compareAttribute' => 'senha', 'message' => 'As senhas não conferem.'],
            [['login', 'loja'], 'string', 'max' => 120],
        ];
    }

    public function attributeLabels()
    {
        return [
            'login' => 'CPF ou E-mail',
            'codigo' => 'Código recebido no WhatsApp (6 dígitos)',
            'senha' => 'Nova Senha',
            'confirmar_senha' => 'Confirmar Nova Senha',
        ];
    }

    public function resetWithCode(): bool
    {
        if (!$this->validate()) {
            return false;
        }

        $usuario = Usuario::findByLogin($this->login);
        if (!$usuario || $usuario->isBlocked() || !$usuario->verifyPasswordResetOtp($this->codigo)) {
            $this->addError('codigo', 'Código inválido, expirado ou tentativas excedidas. Solicite um novo código.');
            return false;
        }

        $usuario->setPassword($this->senha);
        $usuario->removePasswordResetToken();
        $usuario->generateAuthKey();

        return $usuario->save(false, [
            'hash_senha',
            'password_reset_token',
            'password_reset_code_hash',
            'password_reset_expires_at',
            'password_reset_attempts',
            'auth_key',
        ]);
    }
}
