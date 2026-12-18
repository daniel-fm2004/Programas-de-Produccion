Attribute VB_Name = "GuardarPedidosOutlook"
'==================================================================================================
' MACRO DE OUTLOOK · GUARDA SOLOS LOS ARCHIVOS DE PEDIDOS DE MATERIAS PRIMAS
'--------------------------------------------------------------------------------------------------
' Qué hace: cada vez que llega un correo con un Excel de pedidos adjunto, lo guarda en la carpeta
' CARPETA_PEDIDOS (idealmente una carpeta de SharePoint/Teams sincronizada en el PC). En el programa
' de materias primas, "Importar pedidos..." abre el Excel guardado y marca los pedidos que ya estaban.
'
' Instalación (una vez, en el Outlook de la programadora):
'   1. Outlook > Alt+F11 (editor de VBA).
'   2. Archivo > Importar archivo... > este .bas.
'   3. En "ThisOutlookSession" pegar el bloque que está al final de este archivo.
'   4. Cambiar CARPETA_PEDIDOS y, si hace falta, las palabras de PALABRAS_ASUNTO / PALABRAS_ARCHIVO.
'   5. Guardar, cerrar y abrir Outlook. Si Outlook bloquea macros: Archivo > Opciones > Centro de
'      confianza > Configuración de macros > "Notificaciones para todas las macros".
'==================================================================================================
Option Explicit

' Carpeta donde se guardan los pedidos (cámbiala por la carpeta sincronizada de SharePoint)
Public Const CARPETA_PEDIDOS As String = "C:\Users\USUARIO\Essity\Programación de materiales - Pedidos MP\"
' El correo se toma si el asunto O el nombre del adjunto contiene alguna de estas palabras
Public Const PALABRAS_ASUNTO As String = "pedido;pedidos;materias primas"
Public Const PALABRAS_ARCHIVO As String = "pedido;pedidos"

Private Function Contiene(texto As String, lista As String) As Boolean
    Dim p As Variant
    For Each p In Split(LCase(lista), ";")
        If Len(Trim(p)) > 0 And InStr(1, LCase(texto), Trim(p)) > 0 Then Contiene = True: Exit Function
    Next p
End Function

' Revisa un correo y guarda sus adjuntos de Excel si parecen pedidos
Public Sub RevisarCorreo(ByVal correo As Outlook.MailItem)
    Dim adj As Outlook.Attachment, nombre As String, ext As String, destino As String
    If correo.Attachments.Count = 0 Then Exit Sub
    For Each adj In correo.Attachments
        nombre = adj.FileName
        ext = LCase(Mid(nombre, InStrRev(nombre, ".") + 1))
        If (ext = "xlsx" Or ext = "xlsm" Or ext = "xls") And _
           (Contiene(correo.Subject, PALABRAS_ASUNTO) Or Contiene(nombre, PALABRAS_ARCHIVO)) Then
            If Dir(CARPETA_PEDIDOS, vbDirectory) = "" Then MkDir CARPETA_PEDIDOS
            ' fecha y hora del correo al inicio, para no pisar archivos con el mismo nombre
            destino = CARPETA_PEDIDOS & Format(correo.ReceivedTime, "yyyy-mm-dd_hhnn") & "_" & nombre
            If Dir(destino) = "" Then adj.SaveAsFile destino
        End If
    Next adj
End Sub

' Para pasar los correos que ya están en la bandeja (seleccionarlos y ejecutar esta macro)
Public Sub GuardarSeleccionados()
    Dim it As Object, n As Long
    For Each it In Application.ActiveExplorer.Selection
        If TypeOf it Is Outlook.MailItem Then RevisarCorreo it: n = n + 1
    Next it
    MsgBox n & " correo(s) revisados. Pedidos guardados en:" & vbCrLf & CARPETA_PEDIDOS, vbInformation
End Sub

'==================================================================================================
' PEGAR EN "ThisOutlookSession" (revisa cada correo nuevo apenas llega):
'
'   Private Sub Application_NewMailEx(ByVal EntryIDCollection As String)
'       Dim id As Variant, it As Object
'       On Error Resume Next
'       For Each id In Split(EntryIDCollection, ",")
'           Set it = Application.Session.GetItemFromID(id)
'           If TypeOf it Is Outlook.MailItem Then GuardarPedidosOutlook.RevisarCorreo it
'       Next id
'   End Sub
'==================================================================================================
