<?php

namespace app\models;

use yii\base\InvalidArgumentException;
use yii\base\Model;

/**
 * Formulário de definição da nova senha a partir de um token válido.
 */
class ResetPasswordForm extends Model
{
    public $senha;
    public $confirmar_senha;

    private Usuario $_usuario;

    public function __construct(?string $token, array $config = [])
    {
        $usuario = Usuario::findByPasswordResetToken($token);
        if (!$usuario) {
            throw new InvalidArgumentException('Link de redefinição inválido ou expirado.');
        }
        $this->_usuario = $usuario;
        parent::__construct($config);
    }

    public function rules()
    {
        return [
            [['senha', 'confirmar_senha'], 'required', 'message' => 'Este campo é obrigatório.'],
            ['senha', 'string', 'min' => 6, 'tooShort' => 'A senha deve ter pelo menos 6 caracteres.'],
            ['confirmar_senha', 'compare', 'compareAttribute' => 'senha', 'message' => 'As senhas não conferem.'],
        ];
    }

    public function attributeLabels()
    {
        return [
            'senha' => 'Nova Senha',
            'confirmar_senha' => 'Confirmar Nova Senha',
        ];
    }

    public function resetPassword(): bool
    {
        if (!$this->validate()) {
            return false;
        }

        $usuario = $this->_usuario;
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

