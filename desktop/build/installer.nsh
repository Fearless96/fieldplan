; Extra installer steps for FieldPlan
; - allow FieldPlan through the Windows firewall on private/company networks, so workstations
;   and mechanics' phones on the office Wi-Fi can connect to the main computer
!macro customInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="FieldPlan"'
  nsExec::Exec 'netsh advfirewall firewall delete rule name="FieldPlan discovery"'
  nsExec::Exec 'netsh advfirewall firewall add rule name="FieldPlan" dir=in action=allow program="$INSTDIR\FieldPlan.exe" enable=yes profile=private,domain'
  nsExec::Exec 'netsh advfirewall firewall add rule name="FieldPlan discovery" dir=in action=allow protocol=UDP localport=41234 enable=yes profile=private,domain'
!macroend

!macro customUnInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="FieldPlan"'
  nsExec::Exec 'netsh advfirewall firewall delete rule name="FieldPlan discovery"'
!macroend
