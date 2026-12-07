<?php

use yii\db\Migration;

/**
 * Adiciona suporte a código OTP (hash) e controle de tentativas para redefinição de senha.
 */
class m261207_111500_add_password_reset_otp_to_usuarios extends Migration
{
    public function safeUp()
    {
        $this->execute("ALTER TABLE prest_usuarios ADD COLUMN IF NOT EXISTS password_reset_code_hash VARCHAR(255) NULL");
        $this->execute("ALTER TABLE prest_usuarios ADD COLUMN IF NOT EXISTS password_reset_attempts INTEGER NOT NULL DEFAULT 0");
    }

    public function safeDown()
    {
        $this->execute("ALTER TABLE prest_usuarios DROP COLUMN IF EXISTS password_reset_attempts");
        $this->execute("ALTER TABLE prest_usuarios DROP COLUMN IF EXISTS password_reset_code_hash");
    }
}
