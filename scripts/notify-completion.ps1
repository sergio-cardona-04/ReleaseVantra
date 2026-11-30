param(
  [string]$Title = "ReleaseVantra - Trabajo terminado",
  [string]$Message = "El trabajo de ReleaseVantra termino. Consulta el informe de la fase para ver el resultado y las verificaciones."
)

Add-Type -AssemblyName System.Windows.Forms

$notificationOwner = New-Object System.Windows.Forms.Form
$notificationOwner.TopMost = $true
$notificationOwner.ShowInTaskbar = $false

try {
  [System.Windows.Forms.MessageBox]::Show(
    $notificationOwner,
    $Message,
    $Title,
    [System.Windows.Forms.MessageBoxButtons]::OK,
    [System.Windows.Forms.MessageBoxIcon]::Information
  ) | Out-Null
} finally {
  $notificationOwner.Dispose()
}
