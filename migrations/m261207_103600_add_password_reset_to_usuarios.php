<?php

use yii\db\Migration;

/**
 * Adiciona suporte a token de redefinição de senha em prest_usuarios.
 */
class m261207_103600_add_password_reset_to_usuarios extends Migration
{
    public function safeUp()
    {
        $this->execute("ALTER TABLE prest_usuarios ADD COLUMN IF NOT EXISTS password_reset_token VARCHAR(255) NULL");
        $this->execute("ALTER TABLE prest_usuarios ADD COLUMN IF NOT EXISTS password_reset_expires_at TIMESTAMP NULL");
        $this->execute("CREATE INDEX IF NOT EXISTS idx_prest_usuarios_password_reset_token ON prest_usuarios (password_reset_token) WHERE password_reset_token IS NOT NULL");
    }

    public function safeDown()
    {
        $this->execute("DROP INDEX IF EXISTS idx_prest_usuarios_password_reset_token");
        $this->execute("ALTER TABLE prest_usuarios DROP COLUMN IF EXISTS password_reset_expires_at");
        $this->execute("ALTER TABLE prest_usuarios DROP COLUMN IF EXISTS password_reset_token");
    }
}
