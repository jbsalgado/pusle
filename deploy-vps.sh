#!/bin/bash
# ==============================================================================
# Deploy seguro e padronizado para as 7 instâncias das duas VPSs Pulse
# Uso: ./deploy-vps.sh arquivo1 [arquivo2 ...]
#      (ou sem argumentos para enviar o último commit git)
# ==============================================================================
set -e

if [ $# -gt 0 ]; then
    FILES=("$@")
else
    mapfile -t FILES < <(git diff-tree --no-commit-id --name-only -r HEAD)
fi

if [ ${#FILES[@]} -eq 0 ]; then
    echo "Nenhum arquivo especificado para deploy."
    exit 1
fi

echo "=== Validando sintaxe local ==="
for f in "${FILES[@]}"; do
    if [[ "$f" == *.php && -f "$f" ]]; then
        php -l "$f"
    elif [[ "$f" == *sw.js && -f "$f" ]]; then
        node --check "$f"
    fi
done

VPS_PASS="${VPS_PASS:-}"
if [ -z "$VPS_PASS" ] && [ -f "check_vps_status.sh" ]; then
    VPS_PASS=$(grep -m1 '^VPS_PASS=' check_vps_status.sh | cut -d'"' -f2)
fi
if [ -z "$VPS_PASS" ]; then
    echo "Defina a variável VPS_PASS antes de executar."
    exit 1
fi

TAR_FILE="/tmp/pulse_deploy_$$.tar.gz"
tar czf "$TAR_FILE" "${FILES[@]}"

deploy_host() {
    local HOST="$1"
    shift
    local DIRS=("$@")
    echo "=== Enviando para $HOST ==="
    sshpass -p "$VPS_PASS" scp -o StrictHostKeyChecking=no "$TAR_FILE" "root@${HOST}:/tmp/pulse_deploy.tar.gz"
    sshpass -p "$VPS_PASS" ssh -o StrictHostKeyChecking=no "root@${HOST}" "
        set -e
        for D in ${DIRS[*]}; do
            echo \"  -> Atualizando \$D\"
            tar xzf /tmp/pulse_deploy.tar.gz -C \"\$D\"
            cd \"\$D\" && php yii migrate --interactive=0
        done
        rm -f /tmp/pulse_deploy.tar.gz
    "
}

deploy_host "2.25.182.204" "/srv/http/alex-birds/pulse-plus" "/srv/http/construcao/pulse-plus" "/srv/http/sistemas/pulse-plus"
deploy_host "72.61.221.180" "/srv/http/pulse-top-construcoes" "/srv/http/pulse-arte-blusas" "/srv/http/pulse-sara-shop" "/srv/http/pulse-v1"

rm -f "$TAR_FILE"
echo "=== Deploy concluído nas 7 instâncias com sucesso! ==="

