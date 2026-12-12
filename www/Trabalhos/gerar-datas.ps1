# Caminho da pasta Trabalhos no teu computador
$PastaTrabalhos = "C:\Users\USER\OneDrive - Universidade Aberta\Projetos\Site-Home\www\Trabalhos"

# Raiz relativa usada no GitHub / API
$PrefixoRepo = "www/Trabalhos"

# Ficheiro JSON de saída dentro da pasta Trabalhos
$FicheiroSaida = Join-Path $PastaTrabalhos "datas-ficheiros.json"

$MapaDatas = [ordered]@{}

$RaizResolvida = (Resolve-Path $PastaTrabalhos).Path.TrimEnd('\')

Get-ChildItem -Path $RaizResolvida -Recurse -File | ForEach-Object {
    # Ignora o próprio ficheiro de datas e ficheiros ocultos/temporários
    if ($_.Name -eq "datas-ficheiros.json" -or $_.Name.StartsWith(".")) {
        return
    }

    $CaminhoRelativo = $_.FullName.Substring($RaizResolvida.Length).TrimStart('\') -replace '\\', '/'
    $ChaveRepo = "$PrefixoRepo/$CaminhoRelativo"
    $DataIsoUtc = $_.LastWriteTime.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ")

    $MapaDatas[$ChaveRepo] = $DataIsoUtc
}

$Json = $MapaDatas | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText($FicheiroSaida, $Json, [System.Text.UTF8Encoding]::new($false))

Write-Host "Atualizado com sucesso: $FicheiroSaida ($($MapaDatas.Count) ficheiros)" -ForegroundColor Green