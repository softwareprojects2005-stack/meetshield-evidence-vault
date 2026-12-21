import type { CaseStatus, CaseStatusFilter } from "@/lib/meetshield-data";
import type { SupportedLanguage } from "@/lib/preferences";
import { getRoleMeta, type UserRole } from "@/lib/rbac";
import type { RetentionPolicy } from "@/lib/security";

type Translations = Record<SupportedLanguage, string>;

function translation(en: string, es: string): Translations {
  return { en, es };
}

const COPY = {
  Investigate: translation("Investigate", "Investigar"),
  Custody: translation("Custody", "Custodia"),
  Account: translation("Account", "Cuenta"),
  Overview: translation("Overview", "Resumen"),
  "Case files": translation("Case files", "Expedientes"),
  "Case Files page title": translation("Case Files", "Expedientes"),
  "Retention vault": translation("Retention vault", "Archivo de retención"),
  Profile: translation("Profile", "Perfil"),
  Settings: translation("Settings", "Configuración"),
  "Skip to main content": translation("Skip to main content", "Ir al contenido principal"),
  "MeetShield home": translation("MeetShield home", "Inicio de MeetShield"),
  "Collapse sidebar": translation("Collapse sidebar", "Contraer barra lateral"),
  "Expand sidebar": translation("Expand sidebar", "Expandir barra lateral"),
  "Main navigation": translation("Main navigation", "Navegación principal"),
  "Mobile navigation": translation("Mobile navigation", "Navegación móvil"),
  "Sign out": translation("Sign out", "Cerrar sesión"),
  "Sign out could not be completed. Please try again.": translation(
    "Sign out could not be completed. Please try again.",
    "No se pudo cerrar la sesión. Inténtalo de nuevo.",
  ),
  "Evidence console": translation("Evidence console", "Consola de evidencias"),
  "Local analysis": translation("Local analysis", "Análisis local"),
  "Private investigations": translation("Private investigations", "Investigaciones privadas"),
  "Open cases": translation("Open cases", "Abrir expedientes"),
  "Evidence Vault": translation("Evidence Vault", "Archivo de evidencias"),
  "Case search and filters": translation(
    "Case search and filters",
    "Búsqueda y filtros de expedientes",
  ),
  "Retention inventory search and filters": translation(
    "Retention inventory search and filters",
    "Búsqueda y filtros del inventario de conservación",
  ),
  "Search case titles": translation("Search case titles", "Buscar títulos de expedientes"),
  "Filter by case status": translation(
    "Filter by case status",
    "Filtrar por estado del expediente",
  ),
  "All cases": translation("All cases", "Todos los expedientes"),
  Open: translation("Open", "Abierto"),
  Analyzing: translation("Analyzing", "En análisis"),
  "Pending review": translation("Pending review", "Pendiente de revisión"),
  Closed: translation("Closed", "Cerrado"),
  "Clear filters": translation("Clear filters", "Borrar filtros"),
  "1 case found": translation("1 case found", "1 expediente encontrado"),
  "{count} cases found": translation("{count} cases found", "{count} expedientes encontrados"),
  "Showing {first}–{last} of {total}": translation(
    "Showing {first}–{last} of {total}",
    "Mostrando {first}–{last} de {total}",
  ),
  "Showing {first}–{last} of {total}; page {current} of {pages}": translation(
    "Showing {first}–{last} of {total}; page {current} of {pages}",
    "Mostrando {first}–{last} de {total}; página {current} de {pages}",
  ),
  Previous: translation("Previous", "Anterior"),
  Next: translation("Next", "Siguiente"),
  "Previous page": translation("Previous page", "Página anterior"),
  "Next page": translation("Next page", "Página siguiente"),
  "Case results": translation("Case results", "Resultados de expedientes"),
  "Operations / Case files": translation("Operations / Case files", "Operaciones / Expedientes"),
  "{count} records in your workspace": translation(
    "{count} records in your workspace",
    "{count} registros en tu espacio de trabajo",
  ),
  "New case": translation("New case", "Nuevo expediente"),
  "Updated {date}": translation("Updated {date}", "Actualizado: {date}"),
  "No case summary added": translation(
    "No case summary added",
    "No se añadió un resumen del expediente",
  ),
  "No case files yet": translation("No case files yet", "Aún no hay expedientes"),
  "No matching cases": translation("No matching cases", "No hay expedientes coincidentes"),
  "Create a case file to begin organizing an investigation.": translation(
    "Create a case file to begin organizing an investigation.",
    "Crea un expediente para empezar a organizar una investigación.",
  ),
  "Try another title or status filter.": translation(
    "Try another title or status filter.",
    "Prueba con otro título o filtro de estado.",
  ),
  "New record": translation("New record", "Nuevo registro"),
  "Create a case file": translation("Create a case file", "Crear expediente"),
  "Start with a clear title and a short incident summary.": translation(
    "Start with a clear title and a short incident summary.",
    "Empieza con un título claro y un breve resumen del incidente.",
  ),
  "Case title": translation("Case title", "Título del expediente"),
  "e.g. Executive briefing review": translation(
    "e.g. Executive briefing review",
    "p. ej., revisión de una sesión informativa ejecutiva",
  ),
  "Incident summary": translation("Incident summary", "Resumen del incidente"),
  optional: translation("optional", "opcional"),
  "Context relevant to the investigation": translation(
    "Context relevant to the investigation",
    "Contexto relevante para la investigación",
  ),
  "Enter a case title to continue.": translation(
    "Enter a case title to continue.",
    "Introduce un título para continuar.",
  ),
  "Case file created.": translation("Case file created.", "Expediente creado."),
  "The case could not be saved. Please try again.": translation(
    "The case could not be saved. Please try again.",
    "No se pudo guardar el expediente. Inténtalo de nuevo.",
  ),
  "Create case": translation("Create case", "Crear expediente"),
  "Governance / Storage & Retention": translation(
    "Governance / Storage & Retention",
    "Gobernanza / Almacenamiento y conservación",
  ),
  "Media Retention Snapshot": translation(
    "Media Retention Snapshot",
    "Resumen de conservación de medios",
  ),
  "Review legacy retention metadata. Storage writes are disabled until relational, role-enforcing Cloud persistence is available; expiry is not scheduled.":
    translation(
      "Review legacy retention metadata. Storage writes are disabled until relational, role-enforcing Cloud persistence is available; expiry is not scheduled.",
      "Revisa los metadatos de conservación heredados. Las escrituras en el almacenamiento están deshabilitadas hasta que haya persistencia relacional en Cloud con políticas que apliquen los roles; no hay vencimientos programados.",
    ),
  "Open case files": translation("Open case files", "Abrir expedientes"),
  "This action is unavailable until the configured cloud service provides relational workflow tables and role-enforcing policies.":
    translation(
      "This action is unavailable until the configured cloud service provides relational workflow tables and role-enforcing policies.",
      "Esta acción no está disponible hasta que el servicio Cloud configurado proporcione tablas relacionales de flujo de trabajo y políticas que apliquen los roles.",
    ),
  "Referenced Media Size (this page, unverified)": translation(
    "Referenced Media Size (this page, unverified)",
    "Tamaño de medios referenciados (esta página, sin verificar)",
  ),
  "Sum of legacy manifest sizes across the {loaded} loaded cases ({matching} matching); not a measurement of actual bucket usage.":
    translation(
      "Sum of legacy manifest sizes across the {loaded} loaded cases ({matching} matching); not a measurement of actual bucket usage.",
      "Suma de los tamaños de manifiestos heredados en los {loaded} expedientes cargados ({matching} coincidentes); no mide el uso real del bucket.",
    ),
  "Legacy Media References (this page)": translation(
    "Legacy Media References (this page)",
    "Referencias multimedia heredadas (esta página)",
  ),
  "Counts come from owner-editable Storage metadata and are not independently verified.":
    translation(
      "Counts come from owner-editable Storage metadata and are not independently verified.",
      "Los recuentos proceden de metadatos de Storage que el propietario puede editar y no se han verificado de forma independiente.",
    ),
  "Legacy Legal Hold Labels (this page)": translation(
    "Legacy Legal Hold Labels (this page)",
    "Etiquetas heredadas de retención legal (esta página)",
  ),
  "Legacy expiry deadlines are informational only; no scheduled deletion is active.": translation(
    "Legacy expiry deadlines are informational only; no scheduled deletion is active.",
    "Las fechas de vencimiento heredadas son solo informativas; no hay ninguna eliminación programada activa.",
  ),
  "Case retention inventory": translation(
    "Case retention inventory",
    "Inventario de conservación de expedientes",
  ),
  "Case Retention Inventory": translation(
    "Case Retention Inventory",
    "Inventario de conservación de expedientes",
  ),
  "Loading retention inventory": translation(
    "Loading retention inventory",
    "Cargando el inventario de conservación",
  ),
  "Could not load retention inventory": translation(
    "Could not load retention inventory",
    "No se pudo cargar el inventario de conservación",
  ),
  "The retention inventory could not be loaded. Please try again.": translation(
    "The retention inventory could not be loaded. Please try again.",
    "No se pudo cargar el inventario de conservación. Inténtalo de nuevo.",
  ),
  Retry: translation("Retry", "Reintentar"),
  "Owner scope configured; Cloud unverified": translation(
    "Owner scope configured; Cloud unverified",
    "Ámbito del propietario configurado; Cloud sin verificar",
  ),
  "Policy: {policy}": translation("Policy: {policy}", "Política: {policy}"),
  "Expires {date}": translation("Expires {date}", "Vence: {date}"),
  "Zero-Retention (On-device only)": translation(
    "Zero-Retention (On-device only)",
    "Sin retención (solo en el dispositivo)",
  ),
  "30-Day Retention Deadline (not scheduled)": translation(
    "30-Day Retention Deadline (not scheduled)",
    "Plazo de conservación de 30 días (no programado)",
  ),
  "90-Day Retention Deadline (not scheduled)": translation(
    "90-Day Retention Deadline (not scheduled)",
    "Plazo de conservación de 90 días (no programado)",
  ),
  "1-Year Retention Deadline (not scheduled)": translation(
    "1-Year Retention Deadline (not scheduled)",
    "Plazo de conservación de 1 año (no programado)",
  ),
  "Legal Hold label (not enforced)": translation(
    "Legal Hold label (not enforced)",
    "Etiqueta de retención legal (no aplicada)",
  ),
  "KB · legacy status": translation("KB · legacy status", "KB · estado heredado"),
  Purge: translation("Purge", "Purgar"),
  "Only Admin or Lead Investigator roles can purge retained media.": translation(
    "Only Admin or Lead Investigator roles can purge retained media.",
    "Solo los roles de administrador o investigador principal pueden purgar medios conservados.",
  ),
  "Could not purge retained media.": translation(
    "Could not purge retained media.",
    "No se pudieron purgar los medios conservados.",
  ),
  "No reference in snapshot": translation(
    "No reference in snapshot",
    "Sin referencia en la instantánea",
  ),
  Manage: translation("Manage", "Gestionar"),
  "No case records in vault": translation(
    "No case records in vault",
    "No hay expedientes en el archivo",
  ),
  "Create a case file to configure retention policies and manage evidence storage.": translation(
    "Create a case file to configure retention policies and manage evidence storage.",
    "Crea un expediente para configurar la conservación y gestionar el almacenamiento de evidencias.",
  ),
  "Light theme": translation("Light theme", "Tema claro"),
  "Dark theme": translation("Dark theme", "Tema oscuro"),
  "Device default": translation("Device default", "Predeterminado del dispositivo"),
  "Theme: {theme}. Open theme menu": translation(
    "Theme: {theme}. Open theme menu",
    "Tema: {theme}. Abrir menú de temas",
  ),
  "Theme settings": translation("Theme settings", "Configuración del tema"),
  "Workspace / Account": translation("Workspace / Account", "Espacio de trabajo / Cuenta"),
  "Account settings": translation("Account settings", "Configuración de la cuenta"),
  "Manage your investigator profile, assigned workspace role, preferences, and security credentials.":
    translation(
      "Manage your investigator profile, assigned workspace role, preferences, and security credentials.",
      "Administra tu perfil de investigador, el rol asignado, las preferencias y las credenciales de seguridad.",
    ),
  "View profile dossier": translation("View profile dossier", "Ver expediente del perfil"),
  Investigator: translation("Investigator", "Investigador"),
  "Change photo": translation("Change photo", "Cambiar foto"),
  "Upload photo": translation("Upload photo", "Subir foto"),
  Remove: translation("Remove", "Quitar"),
  "Profile settings": translation("Profile settings", "Configuración del perfil"),
  Preferences: translation("Preferences", "Preferencias"),
  "Security & RBAC": translation("Security & RBAC", "Seguridad y control de acceso"),
  "Full / Display name": translation("Full / Display name", "Nombre completo / visible"),
  "Job title": translation("Job title", "Cargo"),
  "e.g. Senior Trust & Safety Investigator": translation(
    "e.g. Senior Trust & Safety Investigator",
    "p. ej., investigador sénior de confianza y seguridad",
  ),
  "Department / Unit": translation("Department / Unit", "Departamento / Unidad"),
  "e.g. Digital Forensics & Fraud": translation(
    "e.g. Digital Forensics & Fraud",
    "p. ej., análisis forense digital y fraude",
  ),
  Organization: translation("Organization", "Organización"),
  "e.g. Acme Financial Corp": translation(
    "e.g. Acme Financial Corp",
    "p. ej., Acme Financial Corp",
  ),
  "Contact phone": translation("Contact phone", "Teléfono de contacto"),
  "Investigator bio / signature note": translation(
    "Investigator bio / signature note",
    "Biografía / nota de firma del investigador",
  ),
  "Credentials or forensic specialization attached to exported PDF reports.": translation(
    "Credentials or forensic specialization attached to exported PDF reports.",
    "Credenciales o especialidad forense que se incluirán en los informes PDF exportados.",
  ),
  "Save profile changes": translation("Save profile changes", "Guardar cambios del perfil"),
  "Appearance theme": translation("Appearance theme", "Tema de apariencia"),
  "Dark (Forensic Slate)": translation("Dark (Forensic Slate)", "Oscuro (pizarra forense)"),
  "Light (Daylight Audit)": translation("Light (Daylight Audit)", "Claro (auditoría diurna)"),
  "System default": translation("System default", "Predeterminado del sistema"),
  "Display language": translation("Display language", "Idioma de visualización"),
  "Reporting timezone": translation("Reporting timezone", "Zona horaria de los informes"),
  "Auto-detect": translation("Auto-detect", "Detectar automáticamente"),
  "Notification alerts": translation("Notification alerts", "Alertas de notificación"),
  "Control which workspace alerts appear for case lifecycle events.": translation(
    "Control which workspace alerts appear for case lifecycle events.",
    "Controla qué alertas del espacio de trabajo aparecen durante el ciclo de vida de un expediente.",
  ),
  "Case status changes": translation("Case status changes", "Cambios en el estado del expediente"),
  "Notify when cases transition to Pending Review or Closed.": translation(
    "Notify when cases transition to Pending Review or Closed.",
    "Avisar cuando un expediente pase a Pendiente de revisión o Cerrado.",
  ),
  "High-risk forensic alerts": translation(
    "High-risk forensic alerts",
    "Alertas forenses de alto riesgo",
  ),
  "Reserved for validated alerting; no automated risk decision is currently made.": translation(
    "Reserved for validated alerting; no automated risk decision is currently made.",
    "Reservado para alertas validadas; actualmente no se toman decisiones de riesgo automatizadas.",
  ),
  "Retention expiry warnings": translation(
    "Retention expiry warnings",
    "Avisos de vencimiento de retención",
  ),
  "Preference only; no scheduled deletion or expiry warning service is active.": translation(
    "Preference only; no scheduled deletion or expiry warning service is active.",
    "Solo es una preferencia; no hay un servicio activo de eliminación programada ni de avisos de vencimiento.",
  ),
  "Review escalations": translation("Review escalations", "Escalaciones de revisión"),
  "Highlight cases flagged or escalated to compliance.": translation(
    "Highlight cases flagged or escalated to compliance.",
    "Resaltar expedientes marcados o escalados al área de cumplimiento.",
  ),
  "Save preferences": translation("Save preferences", "Guardar preferencias"),
  "Account email": translation("Account email", "Correo de la cuenta"),
  "Verified sign-in email. Changing your email sends confirmation links before switching.":
    translation(
      "Verified sign-in email. Changing your email sends confirmation links before switching.",
      "Correo verificado para iniciar sesión. Para cambiarlo, se enviarán enlaces de confirmación.",
    ),
  "Email address": translation("Email address", "Dirección de correo electrónico"),
  "Request email change": translation("Request email change", "Solicitar cambio de correo"),
  "Change password": translation("Change password", "Cambiar contraseña"),
  "New password": translation("New password", "Nueva contraseña"),
  "Minimum 8 characters": translation("Minimum 8 characters", "Mínimo 8 caracteres"),
  "Confirm password": translation("Confirm password", "Confirmar contraseña"),
  "Re-enter password": translation("Re-enter password", "Vuelve a escribir la contraseña"),
  "Assigned Role": translation("Assigned Role", "Rol asignado"),
  "Administrator managed": translation("Administrator managed", "Gestionado por el administrador"),
  "Workspace roles are assigned by an administrator and cannot be changed from profile settings.":
    translation(
      "Workspace roles are assigned by an administrator and cannot be changed from profile settings.",
      "Un administrador asigna los roles del espacio de trabajo; no se pueden cambiar desde el perfil.",
    ),
  "Zero-egress evidence isolation": translation(
    "Zero-egress evidence isolation",
    "Aislamiento de evidencias sin salida de datos",
  ),
  "Meeting recordings are processed locally in your browser. Only case metadata, forensic JSON manifests, and explicitly retained media artifacts stored under your private account/case folder are persisted through the configured cloud service.":
    translation(
      "Meeting recordings are processed locally in your browser. Only case metadata, forensic JSON manifests, and explicitly retained media artifacts stored under your private account/case folder are persisted through the configured cloud service.",
      "Las grabaciones se procesan localmente en el navegador. Solo se guardan mediante el servicio Cloud configurado los metadatos del expediente, los manifiestos JSON forenses y los archivos multimedia retenidos explícitamente en la carpeta privada de la cuenta o del expediente.",
    ),
  "Display name is required.": translation(
    "Display name is required.",
    "El nombre visible es obligatorio.",
  ),
  "Profile and preferences saved.": translation(
    "Profile and preferences saved.",
    "Perfil y preferencias guardados.",
  ),
  "Could not save account settings.": translation(
    "Could not save account settings.",
    "No se pudo guardar la configuración de la cuenta.",
  ),
  "Profile photo updated.": translation("Profile photo updated.", "Foto de perfil actualizada."),
  "Profile photo removed.": translation("Profile photo removed.", "Foto de perfil eliminada."),
  "Image rejected by security inspection.": translation(
    "Image rejected by security inspection.",
    "La imagen fue rechazada por la inspección de seguridad.",
  ),
  "Image integrity could not be verified.": translation(
    "Image integrity could not be verified.",
    "No se pudo verificar la integridad de la imagen.",
  ),
  "Canvas unavailable": translation("Canvas unavailable", "El lienzo no está disponible"),
  "Structural check: {status} · {format} · SHA-256 {hash}…": translation(
    "Structural check: {status} · {format} · SHA-256 {hash}…",
    "Comprobación estructural: {status} · {format} · SHA-256 {hash}…",
  ),
  "Could not save cropped profile photo.": translation(
    "Could not save cropped profile photo.",
    "No se pudo guardar la foto de perfil recortada.",
  ),
  "Profile photo": translation("Profile photo", "Foto de perfil"),
  "Upload & crop avatar": translation("Upload & crop avatar", "Subir y recortar avatar"),
  "Choose a PNG, JPEG, or WebP photo, drag to center, and adjust zoom before saving.": translation(
    "Choose a PNG, JPEG, or WebP photo, drag to center, and adjust zoom before saving.",
    "Elige una imagen PNG, JPEG o WebP, arrástrala para centrarla y ajusta el zoom antes de guardar.",
  ),
  "Avatar crop position": translation("Avatar crop position", "Posición de recorte del avatar"),
  "When a photo is selected, use the arrow keys to position it. Hold Shift for larger movement.":
    translation(
      "When a photo is selected, use the arrow keys to position it. Hold Shift for larger movement.",
      "Cuando selecciones una foto, usa las flechas para colocarla. Mantén Shift para moverla más.",
    ),
  "Horizontal position {x}, vertical position {y}.": translation(
    "Horizontal position {x}, vertical position {y}.",
    "Posición horizontal {x}, posición vertical {y}.",
  ),
  "Select image file": translation("Select image file", "Seleccionar archivo de imagen"),
  "Choose avatar image": translation("Choose avatar image", "Elegir imagen de avatar"),
  "Zoom ({zoom}x)": translation("Zoom ({zoom}x)", "Zoom ({zoom}x)"),
  Reset: translation("Reset", "Restablecer"),
  "Avatar crop zoom": translation("Avatar crop zoom", "Zoom del recorte del avatar"),
  "Choose different photo": translation("Choose different photo", "Elegir otra foto"),
  Cancel: translation("Cancel", "Cancelar"),
  "Save avatar": translation("Save avatar", "Guardar avatar"),
  "Badge {id}": translation("Badge {id}", "Identificación {id}"),
  Updated: translation("Updated", "Actualizado"),
  "Could not remove profile photo.": translation(
    "Could not remove profile photo.",
    "No se pudo eliminar la foto de perfil.",
  ),
  "Enter a new email address to request an update.": translation(
    "Enter a new email address to request an update.",
    "Introduce una dirección de correo nueva para solicitar el cambio.",
  ),
  "Verification link sent to {email}. Confirm both addresses to complete change.": translation(
    "Verification link sent to {email}. Confirm both addresses to complete change.",
    "Se envió un enlace de verificación a {email}. Confirma ambas direcciones para completar el cambio.",
  ),
  "Could not initiate email update.": translation(
    "Could not initiate email update.",
    "No se pudo iniciar el cambio de correo.",
  ),
  "Choose a password with at least 8 characters.": translation(
    "Choose a password with at least 8 characters.",
    "Elige una contraseña de al menos 8 caracteres.",
  ),
  "Passwords do not match.": translation(
    "Passwords do not match.",
    "Las contraseñas no coinciden.",
  ),
  "Password updated successfully.": translation(
    "Password updated successfully.",
    "Contraseña actualizada correctamente.",
  ),
  "Could not update password.": translation(
    "Could not update password.",
    "No se pudo actualizar la contraseña.",
  ),
  "Workspace / Profile view": translation(
    "Workspace / Profile view",
    "Espacio de trabajo / Perfil",
  ),
  "Investigator profile": translation("Investigator profile", "Perfil del investigador"),
  "Identity and reporting metadata attached to your forensic reviews and exported PDF dossiers.":
    translation(
      "Identity and reporting metadata attached to your forensic reviews and exported PDF dossiers.",
      "Datos de identidad e informes incluidos en tus revisiones forenses y expedientes PDF exportados.",
    ),
  "Edit profile & settings": translation(
    "Edit profile & settings",
    "Editar perfil y configuración",
  ),
  "Digital Media & Meeting Forensics Investigator": translation(
    "Digital Media & Meeting Forensics Investigator",
    "Investigador de medios digitales y reuniones",
  ),
  "Badge ID: {id}": translation("Badge ID: {id}", "Identificación: {id}"),
  "Investigator bio": translation("Investigator bio", "Biografía del investigador"),
  "No investigator bio added yet. Add your credentials in Account settings to include them on exported PDF reports.":
    translation(
      "No investigator bio added yet. Add your credentials in Account settings to include them on exported PDF reports.",
      "Aún no hay una biografía. Añade tus credenciales en la configuración de la cuenta para incluirlas en los informes PDF.",
    ),
  "Verified email": translation("Verified email", "Correo verificado"),
  "Organization / Dept": translation("Organization / Dept", "Organización / Departamento"),
  "Not specified": translation("Not specified", "No especificado"),
  "Member since": translation("Member since", "Miembro desde"),
  "Active preferences": translation("Active preferences", "Preferencias activas"),
  Theme: translation("Theme", "Tema"),
  Language: translation("Language", "Idioma"),
  Timezone: translation("Timezone", "Zona horaria"),
  "Alert subscriptions": translation("Alert subscriptions", "Suscripciones a alertas"),
  Enabled: translation("Enabled", "Activado"),
  Muted: translation("Muted", "Silenciado"),
  Admin: translation("Admin", "Administrador"),
  "Lead Investigator": translation("Lead Investigator", "Investigador principal"),
  Reviewer: translation("Reviewer", "Revisor"),
  Analyst: translation("Analyst", "Analista"),
  "Full platform governance, retention overrides, media purge, and final review authority.":
    translation(
      "Full platform governance, retention overrides, media purge, and final review authority.",
      "Control total de la plataforma, excepciones de retención, eliminación de medios y autoridad de revisión final.",
    ),
  "Leads forensic investigations, finalizes dispositions, and manages case retention.": translation(
    "Leads forensic investigations, finalizes dispositions, and manages case retention.",
    "Dirige investigaciones forenses, finaliza decisiones y administra la retención de expedientes.",
  ),
  "Evaluates forensic dossiers, approves/rejects/escalates cases, and configures retention.":
    translation(
      "Evaluates forensic dossiers, approves/rejects/escalates cases, and configures retention.",
      "Evalúa expedientes forenses, aprueba, rechaza o escala casos y configura la retención.",
    ),
  "Creates cases, executes on-device forensic scans, flags anomalies, and exports reports.":
    translation(
      "Creates cases, executes on-device forensic scans, flags anomalies, and exports reports.",
      "Crea expedientes, ejecuta análisis forenses en el dispositivo, marca anomalías y exporta informes.",
    ),
  "Create & edit case records": translation(
    "Create & edit case records",
    "Crear y editar expedientes",
  ),
  "Execute browser forensic scans": translation(
    "Execute browser forensic scans",
    "Ejecutar análisis forenses en el navegador",
  ),
  "Flag cases for inspection": translation(
    "Flag cases for inspection",
    "Marcar expedientes para inspección",
  ),
  "Case Record": translation("Case Record", "Registro del expediente"),
  "Case record": translation("Case record", "Registro del expediente"),
  "Case details": translation("Case details", "Detalles del expediente"),
  "Disposition: {decision}": translation("Disposition: {decision}", "Resolución: {decision}"),
  "No incident summary has been added.": translation(
    "No incident summary has been added.",
    "No se ha añadido ningún resumen del incidente.",
  ),
  "Edit details": translation("Edit details", "Editar detalles"),
  "Export Case Summary": translation("Export Case Summary", "Exportar resumen del expediente"),
  "Forensic Analysis": translation("Forensic Analysis", "Análisis forense"),
  "Retention & Custody": translation("Retention & Custody", "Conservación y custodia"),
  "Review Decisions ({count})": translation(
    "Review Decisions ({count})",
    "Decisiones de revisión ({count})",
  ),
  "Activity & Audit": translation("Activity & Audit", "Actividad y auditoría"),
  "Case & Vault Activity": translation(
    "Case & Vault Activity",
    "Actividad del expediente y del archivo",
  ),
  "Case status": translation("Case status", "Estado del expediente"),
  "Legacy Storage Activity Snapshot · Unverified": translation(
    "Legacy Storage Activity Snapshot · Unverified",
    "Instantánea heredada de actividad de Storage · Sin verificar",
  ),
  "These owner-editable JSON entries are not an authoritative or append-only audit history.":
    translation(
      "These owner-editable JSON entries are not an authoritative or append-only audit history.",
      "Estas entradas JSON editables por el propietario no constituyen un historial de auditoría autoritativo ni append-only.",
    ),
  System: translation("System", "Sistema"),
  "Unknown role (unverified)": translation(
    "Unknown role (unverified)",
    "Rol desconocido (sin verificar)",
  ),
  "Database Record Triggers": translation(
    "Database Record Triggers",
    "Disparadores de registros de base de datos",
  ),
  "No database activity has been recorded.": translation(
    "No database activity has been recorded.",
    "No se ha registrado actividad en la base de datos.",
  ),
  "Record details": translation("Record details", "Detalles del registro"),
  Created: translation("Created", "Creado"),
  "Last updated": translation("Last updated", "Última actualización"),
  "Retention policy": translation("Retention policy", "Política de conservación"),
  "Loaded event entries (includes unverified JSON)": translation(
    "Loaded event entries (includes unverified JSON)",
    "Entradas cargadas (incluye JSON sin verificar)",
  ),
  "The checked-in schema scopes case access by owner, but deployed Cloud policies have not been verified. Storage activity is owner-editable and not tamper-proof.":
    translation(
      "The checked-in schema scopes case access by owner, but deployed Cloud policies have not been verified. Storage activity is owner-editable and not tamper-proof.",
      "El esquema registrado limita el acceso por propietario, pero las políticas Cloud desplegadas no se han verificado. La actividad de Storage es editable por el propietario y no es a prueba de manipulación.",
    ),
  "Changes are added to the case activity history.": translation(
    "Changes are added to the case activity history.",
    "Los cambios se añaden al historial de actividad del expediente.",
  ),
  "Edit case file": translation("Edit case file", "Editar expediente"),
  "Save changes": translation("Save changes", "Guardar cambios"),
  "Case file updated.": translation("Case file updated.", "Expediente actualizado."),
  "The case could not be updated. Please try again.": translation(
    "The case could not be updated. Please try again.",
    "No se pudo actualizar el expediente. Inténtalo de nuevo.",
  ),
  "Case record updated.": translation(
    "Case record updated.",
    "Registro del expediente actualizado.",
  ),
  "Case record created.": translation("Case record created.", "Registro del expediente creado."),
  "Title changed": translation("Title changed", "Título cambiado"),
  "Incident summary changed": translation(
    "Incident summary changed",
    "Resumen del incidente cambiado",
  ),
  "Status set to {status}": translation("Status set to {status}", "Estado establecido en {status}"),
  You: translation("You", "Tú"),
  "Evidence Review & Explainability": translation(
    "Evidence Review & Explainability",
    "Revisión de evidencias y explicabilidad",
  ),
  "Graphical case results": translation(
    "Graphical case results",
    "Resultados gráficos del expediente",
  ),
  "Case analysis summary": translation(
    "Case analysis summary",
    "Resumen del análisis del expediente",
  ),
  INCONCLUSIVE: translation("INCONCLUSIVE", "INCONCLUSO"),
  "Video and face evidence": translation("Video and face evidence", "Evidencia de vídeo y rostro"),
  "Audio evidence": translation("Audio evidence", "Evidencia de audio"),
  "rPPG evidence": translation("rPPG evidence", "Evidencia rPPG"),
  Window: translation("Window", "Ventana"),
  Audio: translation("Audio", "Audio"),
  "Visible-face sample fraction. Geometry is technical, not identity evidence.": translation(
    "Visible-face sample fraction. Geometry is technical, not identity evidence.",
    "Fracción de muestras con rostro visible. La geometría es técnica, no evidencia de identidad.",
  ),
  "Face evidence was not produced for this analysis.": translation(
    "Face evidence was not produced for this analysis.",
    "No se produjo evidencia facial para este análisis.",
  ),
  "Decoded-buffer-relative audio evidence. No container source clock is inferred.": translation(
    "Decoded-buffer-relative audio evidence. No container source clock is inferred.",
    "Evidencia de audio relativa al búfer decodificado. No se infiere un reloj fuente del contenedor.",
  ),
  "Experimental optical processing only. No physiological estimate is claimed.": translation(
    "Experimental optical processing only. No physiological estimate is claimed.",
    "Solo procesamiento óptico experimental. No se afirma ninguna estimación fisiológica.",
  ),
  "Normalized evidence timeline": translation(
    "Normalized evidence timeline",
    "Línea temporal normalizada de evidencias",
  ),
  "Normalized window indices. Video and audio clocks remain separate.": translation(
    "Normalized window indices. Video and audio clocks remain separate.",
    "Índices normalizados de ventanas. Los relojes de vídeo y audio siguen separados.",
  ),
  "Audio energy": translation("Audio energy", "Energía de audio"),
  "Video frame change": translation("Video frame change", "Cambio de fotograma de vídeo"),
  "Video change": translation("Video change", "Cambio de vídeo"),
  "Normalized evidence timeline table": translation(
    "Normalized evidence timeline table",
    "Tabla de la línea temporal normalizada de evidencias",
  ),
  "rPPG engineering spectrum": translation("rPPG engineering spectrum", "Espectro técnico rPPG"),
  "No physiological estimate or authenticity verdict is inferred.": translation(
    "No physiological estimate or authenticity verdict is inferred.",
    "No se infiere ninguna estimación fisiológica ni veredicto de autenticidad.",
  ),
  "Engineering spectral power": translation(
    "Engineering spectral power",
    "Potencia espectral técnica",
  ),
  "Spectrum source:": translation("Spectrum source:", "Origen del espectro:"),
  "Spectrum unavailable": translation("Spectrum unavailable", "Espectro no disponible"),
  "Insufficient quality or no supported experimental rPPG signal was produced.": translation(
    "Insufficient quality or no supported experimental rPPG signal was produced.",
    "Se produjo calidad insuficiente o ninguna señal rPPG experimental compatible.",
  ),
  "Evidence records": translation("Evidence records", "Registros de evidencia"),
  "Insufficient or inconclusive": translation(
    "Insufficient or inconclusive",
    "Insuficiente o inconcluso",
  ),
  "Why this remains inconclusive": translation(
    "Why this remains inconclusive",
    "Por qué esto sigue siendo inconcluso",
  ),
  "The summary shows only produced measurements and quality outcomes. Missing or insufficient evidence is not negative evidence, and no AV offset or physiological result is inferred.":
    translation(
      "The summary shows only produced measurements and quality outcomes. Missing or insufficient evidence is not negative evidence, and no AV offset or physiological result is inferred.",
      "El resumen muestra solo mediciones producidas y resultados de calidad. La evidencia ausente o insuficiente no es evidencia negativa y no se infiere ningún desfase AV ni resultado fisiológico.",
    ),
  "Inspect discrete browser-local observations, sampling intervals, quality gates, and rule-trace abstentions without altering Phase 1 conclusions.":
    translation(
      "Inspect discrete browser-local observations, sampling intervals, quality gates, and rule-trace abstentions without altering Phase 1 conclusions.",
      "Inspecciona observaciones locales discretas del navegador, intervalos de muestreo, controles de calidad y abstenciones de trazas de reglas sin modificar las conclusiones de la Fase 1.",
    ),
  "Export metadata JSON": translation("Export metadata JSON", "Exportar metadatos JSON"),
  "Human-review boundary — reviewer interpretation remains authoritative": translation(
    "Human-review boundary — reviewer interpretation remains authoritative",
    "Límite de revisión humana — la interpretación del revisor sigue siendo autoritativa",
  ),
  "Face observations are technical measurements only.": translation(
    "Face observations are technical measurements only.",
    "Las observaciones faciales son únicamente mediciones técnicas.",
  ),
  "NO_FACE does not establish manipulation.": translation(
    "NO_FACE does not establish manipulation.",
    "NO_FACE no demuestra manipulación.",
  ),
  "Multiple faces do not establish impersonation.": translation(
    "Multiple faces do not establish impersonation.",
    "Varias caras no demuestran suplantación.",
  ),
  "Missing landmarks do not establish suspicious activity.": translation(
    "Missing landmarks do not establish suspicious activity.",
    "La falta de puntos faciales no demuestra actividad sospechosa.",
  ),
  "Insufficient-quality evidence cannot support stronger conclusions.": translation(
    "Insufficient-quality evidence cannot support stronger conclusions.",
    "Las evidencias de calidad insuficiente no permiten conclusiones más firmes.",
  ),
  "MeetShield does not verify identity or prove authenticity, fraud, or manipulation.": translation(
    "MeetShield does not verify identity or prove authenticity, fraud, or manipulation.",
    "MeetShield no verifica identidades ni demuestra autenticidad, fraude o manipulación.",
  ),
  "Building structured evidence bundle from local samples...": translation(
    "Building structured evidence bundle from local samples...",
    "Creando el paquete estructurado de evidencias a partir de muestras locales...",
  ),
  "Evidence review unavailable": translation(
    "Evidence review unavailable",
    "Revisión de evidencias no disponible",
  ),
  "No evidence bundle loaded": translation(
    "No evidence bundle loaded",
    "No hay ningún paquete de evidencias cargado",
  ),
  "Run local media sampling above to inspect browser-local audio and face observations, source-clock timestamps, quality conditions, and rule traces.":
    translation(
      "Run local media sampling above to inspect browser-local audio and face observations, source-clock timestamps, quality conditions, and rule traces.",
      "Ejecuta el muestreo local anterior para inspeccionar observaciones de audio y rostro locales al navegador, marcas de tiempo de relojes fuente, condiciones de calidad y trazas de reglas.",
    ),
  "Total evidence records": translation(
    "Total evidence records",
    "Total de registros de evidencias",
  ),
  "{point} point · {quality} summary": translation(
    "{point} point · {quality} summary",
    "{point} puntuales · {quality} resumen",
  ),
  Available: translation("Available", "Disponible"),
  "Quality checks passed": translation("Quality checks passed", "Controles de calidad superados"),
  Unavailable: translation("Unavailable", "No disponible"),
  "Null / unmeasured": translation("Null / unmeasured", "Nulo / sin medir"),
  "Insufficient quality": translation("Insufficient quality", "Calidad insuficiente"),
  "Failed technical gate": translation("Failed technical gate", "Control técnico no superado"),
  "Abstained / inconclusive": translation("Abstained / inconclusive", "Abstención / inconcluso"),
  "{records} records · {traces} abstained traces": translation(
    "{records} records · {traces} abstained traces",
    "{records} registros · {traces} trazas con abstención",
  ),
  "Method & model provenance": translation(
    "Method & model provenance",
    "Procedencia del método y del modelo",
  ),
  "Engine & schema": translation("Engine & schema", "Motor y esquema"),
  "All records in this bundle are marked UNAVAILABLE with null values (processor unavailable, failed, or cancelled). No partial observations are treated as valid evidence.":
    translation(
      "All records in this bundle are marked UNAVAILABLE with null values (processor unavailable, failed, or cancelled). No partial observations are treated as valid evidence.",
      "Todos los registros de este paquete están marcados como UNAVAILABLE con valores null (procesador no disponible, fallo o cancelación). Ninguna observación parcial se considera evidencia válida.",
    ),
  "This valid evidence bundle contains no records or rule traces to review.": translation(
    "This valid evidence bundle contains no records or rule traces to review.",
    "Este paquete de evidencias válido no contiene registros ni trazas de reglas para revisar.",
  ),
  "Observation Inspector ({count})": translation(
    "Observation Inspector ({count})",
    "Inspector de observaciones ({count})",
  ),
  "Chronological Timeline ({count})": translation(
    "Chronological Timeline ({count})",
    "Cronología ({count})",
  ),
  "Rule Traces & Explainability ({count})": translation(
    "Rule Traces & Explainability ({count})",
    "Trazas de reglas y explicabilidad ({count})",
  ),
  "Filter evidence by status": translation(
    "Filter evidence by status",
    "Filtrar evidencias por estado",
  ),
  "Filter status": translation("Filter status", "Filtrar estado"),
  "All statuses ({count})": translation("All statuses ({count})", "Todos los estados ({count})"),
  "Search evidence records": translation(
    "Search evidence records",
    "Buscar registros de evidencias",
  ),
  "Search evidence by ID, metric, or quality reason": translation(
    "Search evidence by ID, metric, or quality reason",
    "Buscar evidencias por ID, métrica o motivo de calidad",
  ),
  "Search evidence": translation("Search evidence", "Buscar evidencias"),
  "Clear search": translation("Clear search", "Borrar búsqueda"),
  "Locate in timeline": translation("Locate in timeline", "Ubicar en la cronología"),
  "Locate record {id} in timeline": translation(
    "Locate record {id} in timeline",
    "Ubicar el registro {id} en la cronología",
  ),
  "Selected in Inspector": translation("Selected in Inspector", "Seleccionado en el inspector"),
  "Located {id} at {time} on independent source clock {clockId}.": translation(
    "Located {id} at {time} on independent source clock {clockId}.",
    "Se ubicó {id} a las {time} en el reloj de origen independiente {clockId}.",
  ),
  "Located {id} among unplaced observations; actual timestamp unavailable, no timeline position inferred.":
    translation(
      "Located {id} among unplaced observations; actual timestamp unavailable, no timeline position inferred.",
      "Se ubicó {id} entre las observaciones sin ubicación; la marca de tiempo real no está disponible y no se infirió una posición en la cronología.",
    ),
  "No timeline entry for {id}: a verified actual source interval is unavailable, so no position can be established.":
    translation(
      "No timeline entry for {id}: a verified actual source interval is unavailable, so no position can be established.",
      "No hay una entrada cronológica para {id}: no está disponible un intervalo de origen real verificado, por lo que no se puede establecer una posición.",
    ),
  "No timeline entry for {id}: this evidence record is not included among chronological observations.":
    translation(
      "No timeline entry for {id}: this evidence record is not included among chronological observations.",
      "No hay una entrada cronológica para {id}: este registro no está incluido entre las observaciones cronológicas.",
    ),
  "Evidence record {id} is not in the current bundle.": translation(
    "Evidence record {id} is not in the current bundle.",
    "El registro de evidencia {id} no está en el paquete actual.",
  ),
  "Could not display evidence record {id} in the Inspector.": translation(
    "Could not display evidence record {id} in the Inspector.",
    "No se pudo mostrar el registro de evidencia {id} en el inspector.",
  ),
  "Opened evidence {id} in the Inspector; cleared incompatible filters: {filters}.": translation(
    "Opened evidence {id} in the Inspector; cleared incompatible filters: {filters}.",
    "Se abrió {id} en el inspector; se quitaron los filtros incompatibles: {filters}.",
  ),
  "status filter": translation("status filter", "filtro de estado"),
  "branch filter": translation("branch filter", "filtro de rama"),
  "search filter": translation("search filter", "filtro de búsqueda"),
  "Source clock: {clockId}; origin: {origin}": translation(
    "Source clock: {clockId}; origin: {origin}",
    "Reloj de origen: {clockId}; origen: {origin}",
  ),
  "Source clock unavailable; no timeline position assigned.": translation(
    "Source clock unavailable; no timeline position assigned.",
    "Reloj de origen no disponible; no se asignó una posición en la cronología.",
  ),
  "Requested: {requested}; reported actual time: {actual}; source interval unavailable, so no timeline position is assigned.":
    translation(
      "Requested: {requested}; reported actual time: {actual}; source interval unavailable, so no timeline position is assigned.",
      "Solicitado: {requested}; tiempo real informado: {actual}; intervalo de origen no disponible, por lo que no se asigna una posición en la cronología.",
    ),
  "Filter evidence by branch": translation(
    "Filter evidence by branch",
    "Filtrar evidencias por rama",
  ),
  "Evidence record pages": translation(
    "Evidence record pages",
    "Páginas de registros de evidencias",
  ),
  "Timeline pages": translation("Timeline pages", "Páginas de la cronología"),
  "Filter branch": translation("Filter branch", "Filtrar rama"),
  "All branches": translation("All branches", "Todas las ramas"),
  "Face observations (FACE_MOTION)": translation(
    "Face observations (FACE_MOTION)",
    "Observaciones faciales (FACE_MOTION)",
  ),
  "Audio frames (AUDIO_SIGNAL)": translation(
    "Audio frames (AUDIO_SIGNAL)",
    "Fotogramas de audio (AUDIO_SIGNAL)",
  ),
  "rPPG evidence (RPPG)": translation("rPPG evidence (RPPG)", "Evidencia rPPG (RPPG)"),
  "rPPG acquisition frame": translation("rPPG acquisition frame", "Fotograma de adquisición rPPG"),
  "AV synchronization (AUDIO_VIDEO_SYNCHRONIZATION)": translation(
    "AV synchronization (AUDIO_VIDEO_SYNCHRONIZATION)",
    "Sincronización AV (AUDIO_VIDEO_SYNCHRONIZATION)",
  ),
  "Aggregate quality (MEDIA_QUALITY)": translation(
    "Aggregate quality (MEDIA_QUALITY)",
    "Calidad agregada (MEDIA_QUALITY)",
  ),
  "Conservative fusion result (EVIDENCE_FUSION)": translation(
    "Conservative fusion result (EVIDENCE_FUSION)",
    "Resultado de fusión conservadora (EVIDENCE_FUSION)",
  ),
  "0 matching records": translation("0 matching records", "0 registros coincidentes"),
  "No evidence records match the selected filters.": translation(
    "No evidence records match the selected filters.",
    "Ningún registro de evidencias coincide con los filtros seleccionados.",
  ),
  "No evidence records match your search and filters.": translation(
    "No evidence records match your search and filters.",
    "Ningún registro de evidencias coincide con la búsqueda y los filtros.",
  ),
  "Evidence records list": translation("Evidence records list", "Lista de registros de evidencias"),
  "null (unavailable)": translation("null (unavailable)", "nulo (no disponible)"),
  req: translation("req", "sol."),
  unplaced: translation("unplaced", "sin ubicar"),
  "no timestamp": translation("no timestamp", "sin marca de tiempo"),
  "Page {current} / {total}": translation("Page {current} / {total}", "Página {current} / {total}"),
  "Details for {id}": translation("Details for {id}", "Detalles de {id}"),
  "Selected evidence {id}; status {status}": translation(
    "Selected evidence {id}; status {status}",
    "Evidencia seleccionada {id}; estado {status}",
  ),
  "Requested timestamp": translation("Requested timestamp", "Marca de tiempo solicitada"),
  "Decoded-buffer-relative time (source offset unknown)": translation(
    "Decoded-buffer-relative time (source offset unknown)",
    "Tiempo relativo al búfer decodificado (desplazamiento fuente desconocido)",
  ),
  "Actual source timestamp": translation(
    "Actual source timestamp",
    "Marca de tiempo real de la fuente",
  ),
  "ROI kind": translation("ROI kind", "Tipo de ROI"),
  "Per-frame assessment / rejection reason": translation(
    "Per-frame assessment / rejection reason",
    "Evaluación por fotograma / motivo de rechazo",
  ),
  "Not assessed": translation("Not assessed", "No evaluado"),
  "Unavailable (null)": translation("Unavailable (null)", "No disponible (nulo)"),
  "Source stream & clock": translation("Source stream & clock", "Flujo fuente y reloj"),
  "Origin: {origin}": translation("Origin: {origin}", "Origen: {origin}"),
  "Measured value": translation("Measured value", "Valor medido"),
  "Landmark coverage": translation("Landmark coverage", "Cobertura de puntos faciales"),
  "Face-size ratio": translation("Face-size ratio", "Proporción del tamaño facial"),
  "Bounding boxes & landmark geometry": translation(
    "Bounding boxes & landmark geometry",
    "Cuadros delimitadores y geometría de puntos faciales",
  ),
  "Face #{number}: box": translation("Face #{number}: box", "Cara n.º {number}: cuadro"),
  "No face detected in frame.": translation(
    "No face detected in frame.",
    "No se detectó ningún rostro en el fotograma.",
  ),
  "Sampling & processing quality": translation(
    "Sampling & processing quality",
    "Calidad de muestreo y procesamiento",
  ),
  "Processing configuration": translation(
    "Processing configuration",
    "Configuración de procesamiento",
  ),
  null: translation("null", "nulo"),
  "Explanation & limitations": translation(
    "Explanation & limitations",
    "Explicación y limitaciones",
  ),
  "Uncertainty:": translation("Uncertainty:", "Incertidumbre:"),
  "Qualitative; not numerically quantified": translation(
    "Qualitative; not numerically quantified",
    "Cualitativa; no cuantificada numéricamente",
  ),
  "Not quantified": translation("Not quantified", "No cuantificada"),
  "interval coverage": translation("interval coverage", "cobertura del intervalo"),
  "Failure detail: {reason}": translation(
    "Failure detail: {reason}",
    "Detalle del fallo: {reason}",
  ),
  "Observations are grouped by their independent source clock. Gaps are not interpolated and do not imply continuous monitoring or cross-stream alignment.":
    translation(
      "Observations are grouped by their independent source clock. Gaps are not interpolated and do not imply continuous monitoring or cross-stream alignment.",
      "Las observaciones se agrupan por su reloj fuente independiente. Los vacíos no se interpolan y no implican monitorización continua ni alineación entre flujos.",
    ),
  "{gaps} interval gaps · {insufficient} insufficient/inconclusive": translation(
    "{gaps} interval gaps · {insufficient} insufficient/inconclusive",
    "{gaps} vacíos de intervalo · {insufficient} insuficientes/inconclusos",
  ),
  "Chronological observations by source clock": translation(
    "Chronological observations by source clock",
    "Observaciones cronológicas por reloj fuente",
  ),
  "Unsampled interval gap: +{gap}s (not interpolated)": translation(
    "Unsampled interval gap: +{gap}s (not interpolated)",
    "Vacío de intervalo no muestreado: +{gap} s (no interpolado)",
  ),
  "Showing {first}–{last} of {total} timeline observations; page {current} of {pages}": translation(
    "Showing {first}–{last} of {total} timeline observations; page {current} of {pages}",
    "Mostrando {first}–{last} de {total} observaciones cronológicas; página {current} de {pages}",
  ),
  "Showing {first}–{last} of {total} rejected frames; page {current} of {pages}": translation(
    "Showing {first}–{last} of {total} rejected frames; page {current} of {pages}",
    "Mostrando {first}–{last} de {total} fotogramas rechazados; página {current} de {pages}",
  ),
  "Buffer-relative": translation("Buffer-relative", "Relativo al búfer"),
  Actual: translation("Actual", "Real"),
  source: translation("source", "fuente"),
  "Requested: {time}": translation("Requested: {time}", "Solicitado: {time}"),
  "Inspect evidence {id} at {time}": translation(
    "Inspect evidence {id} at {time}",
    "Inspeccionar evidencia {id} a las {time}",
  ),
  "Inspect unplaced evidence {id}; requested {time}; actual timestamp unavailable": translation(
    "Inspect unplaced evidence {id}; requested {time}; actual timestamp unavailable",
    "Inspeccionar evidencia sin ubicar {id}; tiempo solicitado {time}; marca de tiempo real no disponible",
  ),
  Inspect: translation("Inspect", "Inspeccionar"),
  "No observations produced a valid actual source-clock timestamp.": translation(
    "No observations produced a valid actual source-clock timestamp.",
    "Ninguna observación produjo una marca de tiempo válida del reloj fuente real.",
  ),
  "Unplaced / unavailable source-timestamp observations ({count})": translation(
    "Unplaced / unavailable source-timestamp observations ({count})",
    "Observaciones sin ubicar o sin marca de tiempo fuente ({count})",
  ),
  "Unplaced observations without actual timestamp": translation(
    "Unplaced observations without actual timestamp",
    "Observaciones sin ubicar y sin marca de tiempo real",
  ),
  "Requested: {time} · Actual: Unavailable (null)": translation(
    "Requested: {time} · Actual: Unavailable (null)",
    "Solicitado: {time} · Real: no disponible (nulo)",
  ),
  "No rule traces were emitted for this evidence bundle.": translation(
    "No rule traces were emitted for this evidence bundle.",
    "No se emitieron trazas de reglas para este paquete de evidencias.",
  ),
  "Evidence rule traces": translation("Evidence rule traces", "Trazas de reglas de evidencias"),
  "Rule {rule} · v{version}": translation("Rule {rule} · v{version}", "Regla {rule} · v{version}"),
  "Abstention rationale": translation("Abstention rationale", "Justificación de la abstención"),
  "Evaluated rule conditions": translation(
    "Evaluated rule conditions",
    "Condiciones de regla evaluadas",
  ),
  "Supporting evidence references ({count})": translation(
    "Supporting evidence references ({count})",
    "Referencias de evidencias de apoyo ({count})",
  ),
  "Conflicting evidence references ({count})": translation(
    "Conflicting evidence references ({count})",
    "Referencias de evidencias conflictivas ({count})",
  ),
  "Finalize Approve / Reject / Escalate decisions": translation(
    "Finalize Approve / Reject / Escalate decisions",
    "Finalizar decisiones de aprobar, rechazar o escalar",
  ),
  "Modify retention & Legal Hold policies": translation(
    "Modify retention & Legal Hold policies",
    "Modificar políticas de retención y conservación legal",
  ),
  "Purge retained evidence blobs": translation(
    "Purge retained evidence blobs",
    "Eliminar archivos de evidencia retenidos",
  ),
  "Generate & download PDF dossiers": translation(
    "Generate & download PDF dossiers",
    "Generar y descargar expedientes PDF",
  ),
  "Choose language": translation("Choose language", "Elegir idioma"),
  "Reset Password": translation("Reset Password", "Restablecer contraseña"),
  Trust: translation("Trust", "Confianza"),
  Services: translation("Services", "Servicios"),
  Features: translation("Features", "Funciones"),
  "How it works": translation("How it works", "Cómo funciona"),
  "Why MeetShield": translation("Why MeetShield", "Por qué MeetShield"),
  "Open Vault": translation("Open Vault", "Abrir archivo"),
  "Log in": translation("Log in", "Iniciar sesión"),
  "Sign up": translation("Sign up", "Registrarse"),
  "Close navigation menu": translation("Close navigation menu", "Cerrar menú de navegación"),
  "Open navigation menu": translation("Open navigation menu", "Abrir menú de navegación"),
  "Signed in as {name}": translation("Signed in as {name}", "Sesión iniciada como {name}"),
  "On-device media sampling": translation(
    "On-device media sampling",
    "Muestreo multimedia en el dispositivo",
  ),
  "Custody for": translation("Custody for", "Custodia para"),
  "Tamper-Evident Records": translation(
    "Tamper-Evident Records",
    "Registros resistentes a manipulaciones",
  ),
  "Protected Meetings": translation("Protected Meetings", "Reuniones protegidas"),
  "Trusted Evidence Vault": translation(
    "Trusted Evidence Vault",
    "Archivo de evidencias de confianza",
  ),
  "MeetShield keeps meeting-media sampling in the browser and organizes private case records. Hashes and summaries support review. They do not prove authenticity, fraud, or manipulation.":
    translation(
      "MeetShield keeps meeting-media sampling in the browser and organizes private case records. Hashes and summaries support review. They do not prove authenticity, fraud, or manipulation.",
      "MeetShield mantiene el muestreo de medios de reuniones en el navegador y organiza expedientes privados. Los hashes y resúmenes ayudan a la revisión, pero no prueban autenticidad, fraude ni manipulación.",
    ),
  "Go to Dashboard": translation("Go to Dashboard", "Ir al resumen"),
  "Start Investigation": translation("Start Investigation", "Iniciar investigación"),
  "See how it works": translation("See how it works", "Ver cómo funciona"),
  "Trust & security": translation("Trust & security", "Confianza y seguridad"),
  "Privacy by architecture, accountability by design": translation(
    "Privacy by architecture, accountability by design",
    "Privacidad por arquitectura, responsabilidad por diseño",
  ),
  "Raw media sampling stays in the browser. Case records use the configured cloud workspace. Confirm server-side access and retention before relying on them for an investigation.":
    translation(
      "Raw media sampling stays in the browser. Case records use the configured cloud workspace. Confirm server-side access and retention before relying on them for an investigation.",
      "El muestreo de medios originales permanece en el navegador. Los expedientes usan el espacio Cloud configurado. Confirma el acceso y la conservación del servidor antes de usarlos en una investigación.",
    ),
  "Core services": translation("Core services", "Servicios principales"),
  "Three jobs, kept separate on purpose": translation(
    "Three jobs, kept separate on purpose",
    "Tres funciones mantenidas deliberadamente separadas",
  ),
  "Key features": translation("Key features", "Funciones principales"),
  "Built for accountable case review": translation(
    "Built for accountable case review",
    "Creado para una revisión responsable de expedientes",
  ),
  "Media measurements run locally. Case records use the configured workspace. Review and retention workflow writes are currently disabled.":
    translation(
      "Media measurements run locally. Case records use the configured workspace. Review and retention workflow writes are currently disabled.",
      "Las mediciones de medios se ejecutan localmente. Los expedientes usan el espacio configurado. Las escrituras de revisión y conservación están desactivadas.",
    ),
  "Four bounded steps": translation("Four bounded steps", "Cuatro pasos definidos"),
  "From local media sampling to a human review packet": translation(
    "From local media sampling to a human review packet",
    "Del muestreo local de medios a un expediente de revisión humana",
  ),
  "A vault for teams that cannot upload the recording": translation(
    "A vault for teams that cannot upload the recording",
    "Un archivo para equipos que no pueden subir la grabación",
  ),
  "Final step": translation("Final step", "Paso final"),
  "Landing navigation": translation("Landing navigation", "Navegación de inicio"),
  "Mobile landing navigation": translation(
    "Mobile landing navigation",
    "Navegación móvil de inicio",
  ),
  "Your vault is ready.": translation("Your vault is ready.", "Tu archivo está listo."),
  "Open a private investigation workspace.": translation(
    "Open a private investigation workspace.",
    "Abre un espacio privado de investigación.",
  ),
  "Continue into the dashboard to review case files. Sampling still runs on this device.":
    translation(
      "Continue into the dashboard to review case files. Sampling still runs on this device.",
      "Continúa al resumen para revisar expedientes. El muestreo sigue ejecutándose en este dispositivo.",
    ),
  "Create an investigator account, run browser-local exploratory sampling, and export a client-generated case summary.":
    translation(
      "Create an investigator account, run browser-local exploratory sampling, and export a client-generated case summary.",
      "Crea una cuenta de investigador, ejecuta muestreo exploratorio local en el navegador y exporta un resumen de expediente generado por el cliente.",
    ),
  "MeetShield Evidence Vault": translation(
    "MeetShield Evidence Vault",
    "Archivo de evidencias MeetShield",
  ),
  "On-device sampling · Private case records": translation(
    "On-device sampling · Private case records",
    "Muestreo en el dispositivo · Expedientes privados",
  ),
  "Investigator sign-in": translation("Investigator sign-in", "Acceso de investigador"),
  "Human judgment always": translation("Human judgment always", "El juicio humano siempre"),
  "Media processing": translation("Media processing", "Procesamiento multimedia"),
  "100% on-device": translation("100% on-device", "100 % en el dispositivo"),
  "Integrity check": translation("Integrity check", "Comprobación de integridad"),
  "Phase 1 reports": translation("Phase 1 reports", "Informes de fase 1"),
  Inconclusive: translation("Inconclusive", "Inconcluso"),
  "Identity matching": translation("Identity matching", "Coincidencia de identidad"),
  "Not performed": translation("Not performed", "No realizado"),
  "Media sampling runs in the browser; raw meeting video is not uploaded for analysis": translation(
    "Media sampling runs in the browser; raw meeting video is not uploaded for analysis",
    "El muestreo multimedia se ejecuta en el navegador; el vídeo original no se sube para su análisis",
  ),
  "Repository policies scope case records and Storage paths by owner; deployed Cloud policies are unverified":
    translation(
      "Repository policies scope case records and Storage paths by owner; deployed Cloud policies are unverified",
      "Las políticas del repositorio limitan expedientes y rutas de Storage por propietario; las políticas Cloud desplegadas no están verificadas",
    ),
  "Roles come from trusted Supabase app_metadata; role-protected workflow writes are disabled pending Cloud policies":
    translation(
      "Roles come from trusted Supabase app_metadata; role-protected workflow writes are disabled pending Cloud policies",
      "Los roles proceden de app_metadata de confianza de Supabase; las escrituras protegidas están desactivadas hasta contar con políticas Cloud",
    ),
  "File signature and SHA-256 checks are structural checks, not malware scanning": translation(
    "File signature and SHA-256 checks are structural checks, not malware scanning",
    "Las comprobaciones de firma y SHA-256 son estructurales, no análisis de malware",
  ),
  "Case create/update events have a Postgres trigger; Storage workflow records are mutable snapshots":
    translation(
      "Case create/update events have a Postgres trigger; Storage workflow records are mutable snapshots",
      "La creación y actualización de expedientes usan un trigger de Postgres; los registros Storage son instantáneas mutables",
    ),
  "No scheduled server-side retention deletion is configured in this build": translation(
    "No scheduled server-side retention deletion is configured in this build",
    "Esta versión no tiene configurada la eliminación programada de conservación en el servidor",
  ),
  "Local media sampling": translation("Local media sampling", "Muestreo local de medios"),
  "Supported meeting video is sampled in the browser. Raw recordings are not uploaded for analysis, and the sampler does not issue an authenticity verdict.":
    translation(
      "Supported meeting video is sampled in the browser. Raw recordings are not uploaded for analysis, and the sampler does not issue an authenticity verdict.",
      "Los vídeos compatibles se muestrean en el navegador. Las grabaciones originales no se suben para análisis y el muestreador no emite un veredicto de autenticidad.",
    ),
  "Case records stay in the signed-in investigator's workspace. Review and retention writes remain disabled until trusted Cloud controls are deployed.":
    translation(
      "Case records stay in the signed-in investigator's workspace. Review and retention writes remain disabled until trusted Cloud controls are deployed.",
      "Los expedientes permanecen en el espacio del investigador autenticado. Las escrituras de revisión y conservación siguen desactivadas hasta desplegar controles Cloud de confianza.",
    ),
  "Human review boundary": translation("Human review boundary", "Límite de revisión humana"),
  "Measurements, hashes, and case summaries support a person making the call. MeetShield does not verify identity or prove manipulation.":
    translation(
      "Measurements, hashes, and case summaries support a person making the call. MeetShield does not verify identity or prove manipulation.",
      "Las mediciones, hashes y resúmenes ayudan a una persona a decidir. MeetShield no verifica identidades ni demuestra manipulación.",
    ),
  "Browser-Native Forensic Engine": translation(
    "Browser-Native Forensic Engine",
    "Motor forense nativo del navegador",
  ),
  "Run bounded, browser-local technical sampling on supported meeting video. This analysis flow does not upload raw media and does not issue authenticity verdicts.":
    translation(
      "Run bounded, browser-local technical sampling on supported meeting video. This analysis flow does not upload raw media and does not issue authenticity verdicts.",
      "Ejecuta muestreo técnico limitado y local en el navegador sobre vídeos compatibles. Este flujo no sube medios originales ni emite veredictos de autenticidad.",
    ),
  "Exploratory Signal Measurements": translation(
    "Exploratory Signal Measurements",
    "Mediciones exploratorias de señales",
  ),
  "Review sampled audio energy, frame pixel changes, luminance, and correlation. Measurements are unvalidated and do not determine authenticity.":
    translation(
      "Review sampled audio energy, frame pixel changes, luminance, and correlation. Measurements are unvalidated and do not determine authenticity.",
      "Revisa la energía de audio muestreada, cambios de píxel por fotograma, luminancia y correlación. Las mediciones no están validadas y no determinan autenticidad.",
    ),
  "Retention Metadata Preview": translation(
    "Retention Metadata Preview",
    "Vista previa de metadatos de conservación",
  ),
  "Inspect legacy owner-scoped retention metadata. Policy updates, media uploads, purge, and scheduled expiry are disabled until trusted Cloud controls are deployed.":
    translation(
      "Inspect legacy owner-scoped retention metadata. Policy updates, media uploads, purge, and scheduled expiry are disabled until trusted Cloud controls are deployed.",
      "Inspecciona metadatos heredados de conservación limitados al propietario. Las actualizaciones, cargas, purgas y vencimientos programados están desactivados hasta desplegar controles Cloud de confianza.",
    ),
  "Review Disposition Preview": translation(
    "Review Disposition Preview",
    "Vista previa de resolución de revisión",
  ),
  "Review the proposed Approve, Reject, Flag, and Escalate workflow. Submissions and authoritative decision history remain unavailable pending trusted relational persistence.":
    translation(
      "Review the proposed Approve, Reject, Flag, and Escalate workflow. Submissions and authoritative decision history remain unavailable pending trusted relational persistence.",
      "Revisa el flujo propuesto de aprobar, rechazar, marcar y escalar. Los envíos y el historial autoritativo no están disponibles hasta contar con persistencia relacional de confianza.",
    ),
  "Branded PDF Case Reports": translation(
    "Branded PDF Case Reports",
    "Informes PDF con identidad de marca",
  ),
  "Generate client-side case summaries with SHA-256 integrity checks and explicitly unvalidated measurements. Legacy workflow snapshots are labeled unverified.":
    translation(
      "Generate client-side case summaries with SHA-256 integrity checks and explicitly unvalidated measurements. Legacy workflow snapshots are labeled unverified.",
      "Genera resúmenes del expediente en el cliente con comprobaciones SHA-256 y mediciones explícitamente no validadas. Las instantáneas heredadas se etiquetan como no verificadas.",
    ),
  "Session-scoped access": translation("Session-scoped access", "Acceso limitado a la sesión"),
  "The vault opens only after Supabase authentication. Google and email sign-in return you here, then into your own case workspace.":
    translation(
      "The vault opens only after Supabase authentication. Google and email sign-in return you here, then into your own case workspace.",
      "El archivo solo se abre tras autenticarse con Supabase. El acceso por Google o correo vuelve aquí y después al espacio personal.",
    ),
  "Create Case & Ingest Locally": translation(
    "Create Case & Ingest Locally",
    "Crear expediente e ingerir localmente",
  ),
  "Open a case and select supported local video. File size, signature, duration, and resolution limits are checked before media hashing and sampling.":
    translation(
      "Open a case and select supported local video. File size, signature, duration, and resolution limits are checked before media hashing and sampling.",
      "Abre un expediente y selecciona un vídeo local compatible. Antes del hash y muestreo se verifican tamaño, firma, duración y resolución.",
    ),
  "On-Device Signal Sampling": translation(
    "On-Device Signal Sampling",
    "Muestreo de señales en el dispositivo",
  ),
  "Review exploratory pixel and audio measurements in a time-indexed sample view. The sampler does not generate an authenticity verdict.":
    translation(
      "Review exploratory pixel and audio measurements in a time-indexed sample view. The sampler does not generate an authenticity verdict.",
      "Revisa mediciones exploratorias de píxeles y audio en una vista temporal. El muestreador no genera un veredicto de autenticidad.",
    ),
  "Review Workflow (Unavailable)": translation(
    "Review Workflow (Unavailable)",
    "Flujo de revisión (no disponible)",
  ),
  "Review legacy owner-scoped retention metadata. Review decisions and retention changes remain disabled until relational Cloud policies are deployed.":
    translation(
      "Review legacy owner-scoped retention metadata. Review decisions and retention changes remain disabled until relational Cloud policies are deployed.",
      "Revisa metadatos heredados limitados al propietario. Las decisiones y cambios de conservación siguen desactivados hasta desplegar políticas Cloud relacionales.",
    ),
  "Export a Case Summary": translation(
    "Export a Case Summary",
    "Exportar un resumen del expediente",
  ),
  "Download a client-generated summary with measurement limitations. Legacy Storage activity is an unverified snapshot, not an audit or chain-of-custody record.":
    translation(
      "Download a client-generated summary with measurement limitations. Legacy Storage activity is an unverified snapshot, not an audit or chain-of-custody record.",
      "Descarga un resumen generado por el cliente con sus limitaciones. La actividad heredada de Storage es una instantánea no verificada, no una auditoría ni registro de custodia.",
    ),
  "Finance & Executive Security": translation(
    "Finance & Executive Security",
    "Seguridad financiera y ejecutiva",
  ),
  "Executive Impersonation Defense": translation(
    "Executive Impersonation Defense",
    "Defensa frente a suplantación ejecutiva",
  ),
  "Support human review of suspicious treasury or wire-transfer video briefings without uploading raw recordings for analysis.":
    translation(
      "Support human review of suspicious treasury or wire-transfer video briefings without uploading raw recordings for analysis.",
      "Apoya la revisión humana de reuniones sospechosas sobre tesorería o transferencias sin subir grabaciones originales.",
    ),
  "Legal & Compliance": translation("Legal & Compliance", "Legal y cumplimiento"),
  "Counsel Case Summaries": translation(
    "Counsel Case Summaries",
    "Resúmenes de expediente para asesoría",
  ),
  "Export exploratory case summaries for counsel's independent review. This build does not provide authoritative Legal Hold or retention auditing.":
    translation(
      "Export exploratory case summaries for counsel's independent review. This build does not provide authoritative Legal Hold or retention auditing.",
      "Exporta resúmenes exploratorios para revisión independiente del asesor jurídico. Esta versión no proporciona auditoría autoritativa de retención legal.",
    ),
  "Talent & HR Trust": translation("Talent & HR Trust", "Confianza de talento y RR. HH."),
  "Remote Candidate Review": translation(
    "Remote Candidate Review",
    "Revisión remota de candidatos",
  ),
  "Organize suspected proxy-interview or video-overlay concerns for qualified human reviewers; measurements are not identity verification.":
    translation(
      "Organize suspected proxy-interview or video-overlay concerns for qualified human reviewers; measurements are not identity verification.",
      "Organiza sospechas de entrevista por sustitución o superposición de vídeo para revisores humanos cualificados; las mediciones no verifican identidad.",
    ),
  "SOC & Trust Teams": translation("SOC & Trust Teams", "Equipos SOC y de confianza"),
  "On-device Signal Triage": translation(
    "On-device Signal Triage",
    "Clasificación local de señales",
  ),
  "Review on-device signal samples. Cross-user review decisions and workflow audit history are not enabled in this build.":
    translation(
      "Review on-device signal samples. Cross-user review decisions and workflow audit history are not enabled in this build.",
      "Revisa muestras locales de señales. Las decisiones entre usuarios y el historial de auditoría no están habilitados en esta versión.",
    ),
  "Illustrative preview": translation("Illustrative preview", "Vista previa ilustrativa"),
  "Console preview tabs": translation("Console preview tabs", "Pestañas de vista previa"),
  "Forensic signals": translation("Forensic signals", "Señales forenses"),
  "Review decision": translation("Review decision", "Decisión de revisión"),
  "Mean luminance": translation("Mean luminance", "Luminancia media"),
  "Sampled pixels": translation("Sampled pixels", "Píxeles muestreados"),
  "Frame edge diff.": translation("Frame edge diff.", "Dif. de bordes"),
  "Pixel measurement": translation("Pixel measurement", "Medición de píxeles"),
  "Activity corr.": translation("Activity corr.", "Correlación actividad"),
  "Exploratory only": translation("Exploratory only", "Solo exploratorio"),
  "Sampled media activity (00:00 – 02:14)": translation(
    "Sampled media activity (00:00 – 02:14)",
    "Actividad multimedia muestreada (00:00 – 02:14)",
  ),
  "Example preview": translation("Example preview", "Vista previa de ejemplo"),
  "Exploratory measurements only · No authenticity verdict": translation(
    "Exploratory measurements only · No authenticity verdict",
    "Solo mediciones exploratorias · Sin veredicto de autenticidad",
  ),
  Sample: translation("Sample", "Muestra"),
  "Legacy 30-Day Deadline (not scheduled)": translation(
    "Legacy 30-Day Deadline (not scheduled)",
    "Plazo heredado de conservación de 30 días (no programado)",
  ),
  "Active policy": translation("Active policy", "Política activa"),
  "File signature check": translation("File signature check", "Comprobación de firma"),
  "Clean · Signature verified": translation(
    "Clean · Signature verified",
    "Limpio · Firma verificada",
  ),
  "Expiry automation": translation("Expiry automation", "Automatización de vencimiento"),
  "Not configured": translation("Not configured", "No configurado"),
  "Example screen only. Retention and media writes are disabled until server-enforced Cloud policies are deployed.":
    translation(
      "Example screen only. Retention and media writes are disabled until server-enforced Cloud policies are deployed.",
      "Solo una pantalla de ejemplo. La conservación y las escrituras multimedia están desactivadas hasta desplegar políticas Cloud aplicadas por servidor.",
    ),
  "Example disposition (unverified)": translation(
    "Example disposition (unverified)",
    "Resolución de ejemplo (sin verificar)",
  ),
  "Illustrative only · Decision submissions are unavailable": translation(
    "Illustrative only · Decision submissions are unavailable",
    "Solo ilustrativo · Los envíos de decisiones no están disponibles",
  ),
  "Legacy decision data may be modified by the case owner. It is not an authoritative review record.":
    translation(
      "Legacy decision data may be modified by the case owner. It is not an authoritative review record.",
      "Los datos heredados pueden ser modificados por el propietario. No constituyen un registro autoritativo.",
    ),
  "Illustrative activity item": translation(
    "Illustrative activity item",
    "Elemento ilustrativo de actividad",
  ),
  "Not a live record": translation("Not a live record", "No es un registro activo"),
  "Local challenge-response capture": translation(
    "Local challenge-response capture",
    "Captura local de respuesta a desafío",
  ),
  "Face the camera and state: “MeetShield local verification response.”": translation(
    "Face the camera and state: “MeetShield local verification response.”",
    "Mira a la cámara y di: «Respuesta de verificación local de MeetShield».",
  ),
  "Turn slowly toward the left, then toward the right.": translation(
    "Turn slowly toward the left, then toward the right.",
    "Gira lentamente hacia la izquierda y luego hacia la derecha.",
  ),
  "Count aloud from one through five while facing the camera.": translation(
    "Count aloud from one through five while facing the camera.",
    "Cuenta en voz alta del uno al cinco mirando a la cámara.",
  ),
  "Create a random prompt and explicitly consent before local media capture. Requested action and timing are not verified; media is not uploaded and no identity or authenticity inference is made.":
    translation(
      "Create a random prompt and explicitly consent before local media capture. Requested action and timing are not verified; media is not uploaded and no identity or authenticity inference is made.",
      "Crea un desafío aleatorio y confirma tu consentimiento antes de la captura local. No se verifica la acción ni el tiempo solicitados; el medio no se sube y no se infieren identidad ni autenticidad.",
    ),
  "I consent to capture audio and video in this browser session.": translation(
    "I consent to capture audio and video in this browser session.",
    "Doy mi consentimiento para capturar audio y video en esta sesión del navegador.",
  ),
  "Capture records media only; it does not verify whether the requested action or timing occurred.":
    translation(
      "Capture records media only; it does not verify whether the requested action or timing occurred.",
      "La captura solo graba medios; no verifica si se realizó la acción solicitada ni su duración.",
    ),
  "Requested action verification: not performed.": translation(
    "Requested action verification: not performed.",
    "Verificación de la acción solicitada: no realizada.",
  ),
  "Browser capture ran for {recorded} of the requested {requested} seconds; media duration and requested action are not independently verified.":
    translation(
      "Browser capture ran for {recorded} of the requested {requested} seconds; media duration and requested action are not independently verified.",
      "La captura del navegador duró {recorded} de los {requested} segundos solicitados; la duración del medio y la acción solicitada no se verifican de forma independiente.",
    ),
  "Secure random challenge generation is unavailable in this browser.": translation(
    "Secure random challenge generation is unavailable in this browser.",
    "La generación segura de desafíos aleatorios no está disponible en este navegador.",
  ),
  "This challenge expired before capture. Create a new challenge.": translation(
    "This challenge expired before capture. Create a new challenge.",
    "Este desafío venció antes de la captura. Crea un desafío nuevo.",
  ),
  "Confirm consent before starting capture.": translation(
    "Confirm consent before starting capture.",
    "Confirma tu consentimiento antes de iniciar la captura.",
  ),
  "Requesting camera and microphone access...": translation(
    "Requesting camera and microphone access...",
    "Solicitando acceso a la cámara y al micrófono...",
  ),
  "The local recording failed. No challenge action was verified.": translation(
    "The local recording failed. No challenge action was verified.",
    "Falló la grabación local. No se verificó ninguna acción del desafío.",
  ),
  "Session memory only": translation("Session memory only", "Solo memoria de sesión"),
  "Nonce: {nonce}": translation("Nonce: {nonce}", "Nonce: {nonce}"),
  "{seconds} seconds remaining": translation(
    "{seconds} seconds remaining",
    "Quedan {seconds} segundos",
  ),
  "Camera and microphone capture is not supported by this browser.": translation(
    "Camera and microphone capture is not supported by this browser.",
    "Este navegador no admite la captura de cámara y micrófono.",
  ),
  "Camera or microphone permission could not be granted.": translation(
    "Camera or microphone permission could not be granted.",
    "No se pudo conceder permiso para la cámara o el micrófono.",
  ),
  "No media was captured. Please try again.": translation(
    "No media was captured. Please try again.",
    "No se capturó ningún medio. Inténtalo de nuevo.",
  ),
  "Local challenge captured. No media was uploaded.": translation(
    "Local challenge captured. No media was uploaded.",
    "Desafío local capturado. No se subió ningún medio.",
  ),
  "The capture could not be finalized.": translation(
    "The capture could not be finalized.",
    "No se pudo finalizar la captura.",
  ),
  "Challenge used": translation("Challenge used", "Desafío utilizado"),
  "Create challenge": translation("Create challenge", "Crear desafío"),
  "Start local capture": translation("Start local capture", "Iniciar captura local"),
  "Stop capture": translation("Stop capture", "Detener captura"),
  "Download media & metadata": translation(
    "Download media & metadata",
    "Descargar medio y metadatos",
  ),
  "Challenge capture": translation("Challenge capture", "Captura de desafío"),
  "Challenge in progress": translation("Challenge in progress", "Desafío en curso"),
  "Create new challenge": translation("Create new challenge", "Crear nuevo desafío"),
  "Sign Up": translation("Sign Up", "Registrarse"),
  "Log In": translation("Log In", "Iniciar sesión"),
  "First name": translation("First name", "Nombre"),
  "Last name": translation("Last name", "Apellidos"),
  "Get Started with Us": translation("Get Started with Us", "Comienza con nosotros"),
  "Welcome Back": translation("Welcome Back", "Bienvenido de nuevo"),
  "Complete these easy steps to register your account.": translation(
    "Complete these easy steps to register your account.",
    "Completa estos sencillos pasos para registrar tu cuenta.",
  ),
  "Login to access your secure evidence vault.": translation(
    "Login to access your secure evidence vault.",
    "Inicia sesión para acceder a tu archivo seguro de evidencias.",
  ),
  "Sign up your account": translation("Sign up your account", "Registra tu cuenta"),
  "Set up your workspace": translation("Set up your workspace", "Configura tu espacio de trabajo"),
  "Set up your profile": translation("Set up your profile", "Configura tu perfil"),
  "Private vault · Browser-local analysis": translation(
    "Private vault · Browser-local analysis",
    "Archivo privado · Análisis local en el navegador",
  ),
  Home: translation("Home", "Inicio"),
  "Sign Up Account": translation("Sign Up Account", "Registrar cuenta"),
  "Log In to Your Account": translation("Log In to Your Account", "Iniciar sesión en tu cuenta"),
  "Enter your personal data to create your account.": translation(
    "Enter your personal data to create your account.",
    "Introduce tus datos personales para crear la cuenta.",
  ),
  "Enter your credentials to continue.": translation(
    "Enter your credentials to continue.",
    "Introduce tus credenciales para continuar.",
  ),
  "Continue with Google": translation("Continue with Google", "Continuar con Google"),
  Or: translation("Or", "O"),
  "First Name": translation("First Name", "Nombre"),
  "Last Name": translation("Last Name", "Apellidos"),
  Password: translation("Password", "Contraseña"),
  "Forgot Password": translation("Forgot Password", "Olvidé mi contraseña"),
  "Must be at least 8 characters.": translation(
    "Must be at least 8 characters.",
    "Debe tener al menos 8 caracteres.",
  ),
  "Return to sign in": translation("Return to sign in", "Volver al inicio de sesión"),
  "Already have an account?": translation("Already have an account?", "¿Ya tienes una cuenta?"),
  "Don't have an account?": translation("Don't have an account?", "¿No tienes una cuenta?"),
  "A confirmation link was sent to {email}. Open it before signing in.": translation(
    "A confirmation link was sent to {email}. Open it before signing in.",
    "Se envió un enlace de confirmación a {email}. Ábrelo antes de iniciar sesión.",
  ),
  "We couldn't create your account. Check your details and try again.": translation(
    "We couldn't create your account. Check your details and try again.",
    "No pudimos crear tu cuenta. Revisa los datos e inténtalo de nuevo.",
  ),
  "That email and password combination could not be verified.": translation(
    "That email and password combination could not be verified.",
    "No se pudo verificar esa combinación de correo y contraseña.",
  ),
  "Sign-in is temporarily unavailable. Please try again.": translation(
    "Sign-in is temporarily unavailable. Please try again.",
    "El inicio de sesión no está disponible temporalmente. Inténtalo de nuevo.",
  ),
  "Google sign-in could not be started. Try again or use email.": translation(
    "Google sign-in could not be started. Try again or use email.",
    "No se pudo iniciar el acceso con Google. Inténtalo de nuevo o usa el correo.",
  ),
  "Google sign-in did not provide an authorization page.": translation(
    "Google sign-in did not provide an authorization page.",
    "El acceso con Google no proporcionó una página de autorización.",
  ),
  "Google sign-in could not be completed.": translation(
    "Google sign-in could not be completed.",
    "No se pudo completar el acceso con Google.",
  ),
  "Confirm the verification email before signing in.": translation(
    "Confirm the verification email before signing in.",
    "Confirma el correo de verificación antes de iniciar sesión.",
  ),
  "The email or password is incorrect.": translation(
    "The email or password is incorrect.",
    "El correo o la contraseña son incorrectos.",
  ),
  "This email address is not accepted. Use a valid email address that can receive mail.":
    translation(
      "This email address is not accepted. Use a valid email address that can receive mail.",
      "Esta dirección de correo no se acepta. Usa una dirección válida que pueda recibir correo.",
    ),
  "An account with this email already exists. Sign in or reset your password.": translation(
    "An account with this email already exists. Sign in or reset your password.",
    "Ya existe una cuenta con este correo. Inicia sesión o restablece la contraseña.",
  ),
  "Account signup is temporarily unavailable.": translation(
    "Account signup is temporarily unavailable.",
    "El registro de cuentas no está disponible temporalmente.",
  ),
  "Enter a valid email address.": translation(
    "Enter a valid email address.",
    "Introduce una dirección de correo válida.",
  ),
  "Choose a stronger password with at least 8 characters.": translation(
    "Choose a stronger password with at least 8 characters.",
    "Elige una contraseña más segura de al menos 8 caracteres.",
  ),
  "Too many attempts. Wait a moment and try again.": translation(
    "Too many attempts. Wait a moment and try again.",
    "Demasiados intentos. Espera un momento y vuelve a intentarlo.",
  ),
  "Account recovery": translation("Account recovery", "Recuperación de cuenta"),
  "Reset your password": translation("Reset your password", "Restablecer la contraseña"),
  "A secure recovery link will be sent to your account email.": translation(
    "A secure recovery link will be sent to your account email.",
    "Se enviará un enlace seguro de recuperación al correo de tu cuenta.",
  ),
  "The reset link could not be sent. Check the email address and try again.": translation(
    "The reset link could not be sent. Check the email address and try again.",
    "No se pudo enviar el enlace de restablecimiento. Revisa el correo e inténtalo de nuevo.",
  ),
  "If the address is registered, a recovery link is on its way.": translation(
    "If the address is registered, a recovery link is on its way.",
    "Si la dirección está registrada, se enviará un enlace de recuperación.",
  ),
  "Send recovery link": translation("Send recovery link", "Enviar enlace de recuperación"),
  "Back to sign in": translation("Back to sign in", "Volver al inicio de sesión"),
  "Choose a new password": translation("Choose a new password", "Elegir una contraseña nueva"),
  "Open this page from the recovery link sent to your email.": translation(
    "Open this page from the recovery link sent to your email.",
    "Abre esta página desde el enlace de recuperación enviado a tu correo.",
  ),
  "The passwords do not match.": translation(
    "The passwords do not match.",
    "Las contraseñas no coinciden.",
  ),
  "Use at least 8 characters.": translation(
    "Use at least 8 characters.",
    "Usa al menos 8 caracteres.",
  ),
  "The password could not be updated. Request a new recovery link and try again.": translation(
    "The password could not be updated. Request a new recovery link and try again.",
    "No se pudo actualizar la contraseña. Solicita un enlace nuevo e inténtalo de nuevo.",
  ),
  "Your password has been updated.": translation(
    "Your password has been updated.",
    "Tu contraseña se ha actualizado.",
  ),
  "Return to MeetShield": translation("Return to MeetShield", "Volver a MeetShield"),
  "Confirm new password": translation("Confirm new password", "Confirmar contraseña nueva"),
  "Update password": translation("Update password", "Actualizar contraseña"),
  "This recovery link is missing or expired. Request a new one to continue.": translation(
    "This recovery link is missing or expired. Request a new one to continue.",
    "Este enlace de recuperación falta o ha caducado. Solicita uno nuevo para continuar.",
  ),
  "Completing secure sign-in": translation(
    "Completing secure sign-in",
    "Completando el inicio de sesión seguro",
  ),
  "Checking Google authorization…": translation(
    "Checking Google authorization…",
    "Comprobando autorización de Google…",
  ),
  "Google sign-in was cancelled or permission was denied.": translation(
    "Google sign-in was cancelled or permission was denied.",
    "El acceso con Google fue cancelado o se denegó el permiso.",
  ),
  "The sign-in callback did not create a session.": translation(
    "The sign-in callback did not create a session.",
    "La devolución de inicio de sesión no creó una sesión.",
  ),
  Dashboard: translation("Dashboard", "Resumen"),
  "Investigation overview": translation("Investigation overview", "Resumen de la investigación"),
  "Live overview of your MeetShield investigation case files.": translation(
    "Live overview of your MeetShield investigation case files.",
    "Resumen actual de los expedientes de investigación de MeetShield.",
  ),
  "Operations / Overview": translation("Operations / Overview", "Operaciones / Resumen"),
  "Welcome back, {name}": translation("Welcome back, {name}", "Bienvenido de nuevo, {name}"),
  "On-device signal sampling, case retention controls, and human review decisions.": translation(
    "On-device signal sampling, case retention controls, and human review decisions.",
    "Muestreo de señales en el dispositivo, controles de conservación del expediente y decisiones de revisión humana.",
  ),
  "All case files": translation("All case files", "Todos los expedientes"),
  "In your workspace": translation("In your workspace", "En tu espacio de trabajo"),
  "Active investigations": translation("Active investigations", "Investigaciones activas"),
  "Awaiting disposition": translation("Awaiting disposition", "A la espera de resolución"),
  "Recorded outcomes": translation("Recorded outcomes", "Resultados registrados"),
  "Closed cases": translation("Closed cases", "Expedientes cerrados"),
  "Case totals": translation("Case totals", "Totales de expedientes"),
  "Case activity": translation("Case activity", "Actividad de expedientes"),
  "Recently updated": translation("Recently updated", "Actualizados recientemente"),
  "Create your first case file to record exploratory media measurements and export a PDF case report.":
    translation(
      "Create your first case file to record exploratory media measurements and export a PDF case report.",
      "Crea tu primer expediente para registrar mediciones exploratorias de medios y exportar un informe PDF del expediente.",
    ),
  "Create a case": translation("Create a case", "Crear un expediente"),
  "On-device signal sampling": translation(
    "On-device signal sampling",
    "Muestreo de señales en el dispositivo",
  ),
  "Exploratory audio and pixel measurements run locally and do not determine authenticity.":
    translation(
      "Exploratory audio and pixel measurements run locally and do not determine authenticity.",
      "Las mediciones exploratorias de audio y píxeles se ejecutan localmente y no determinan la autenticidad.",
    ),
  "Private case custody": translation("Private case custody", "Custodia privada del expediente"),
  "Only your authenticated account can access case records, retained blobs, and audit logs.":
    translation(
      "Only your authenticated account can access case records, retained blobs, and audit logs.",
      "Solo tu cuenta autenticada puede acceder a los registros del expediente, los archivos retenidos y los registros de auditoría.",
    ),
  "Human judgment central": translation("Human judgment central", "El juicio humano es central"),
  "Approve, Reject, Flag, and Escalate dispositions remain accountable to verified reviewers.":
    translation(
      "Approve, Reject, Flag, and Escalate dispositions remain accountable to verified reviewers.",
      "Las resoluciones de aprobación, rechazo, marcado y escalado siguen siendo responsabilidad de revisores verificados.",
    ),
  "Retention Metadata Snapshot": translation(
    "Retention Metadata Snapshot",
    "Instantánea de metadatos de conservación",
  ),
  "Hold Snapshot": translation("Hold Snapshot", "Instantánea de retención"),
  "Storage Snapshot": translation("Storage Snapshot", "Instantánea de almacenamiento"),
  "Retention values below are read from owner-editable Storage JSON. Expiry deadlines are not enforced by a scheduled server process.":
    translation(
      "Retention values below are read from owner-editable Storage JSON. Expiry deadlines are not enforced by a scheduled server process.",
      "Los valores de conservación siguientes se leen de JSON de Storage editable por el propietario. Las fechas de vencimiento no se aplican mediante ningún proceso programado del servidor.",
    ),
  "Stored policy value": translation("Stored policy value", "Valor de política almacenado"),
  "Legal Hold justification": translation(
    "Legal Hold justification",
    "Justificación de retención legal",
  ),
  "e.g. Counsel preservation order #2026-114": translation(
    "e.g. Counsel preservation order #2026-114",
    "p. ej., orden de conservación del asesor jurídico n.º 2026-114",
  ),
  "Stored expiry deadline": translation(
    "Stored expiry deadline",
    "Fecha de vencimiento almacenada",
  ),
  "Deadline suppressed (not enforced)": translation(
    "Deadline suppressed (not enforced)",
    "Fecha suprimida (no aplicada)",
  ),
  "None (Zero-Retention)": translation("None (Zero-Retention)", "Ninguna (sin retención)"),
  "Legacy Storage record says media was purged on {date}; this is unverified.": translation(
    "Legacy Storage record says media was purged on {date}; this is unverified.",
    "El registro heredado de Storage indica que los medios se purgaron el {date}; no está verificado.",
  ),
  "Saving policy...": translation("Saving policy...", "Guardando política..."),
  "Apply retention policy": translation(
    "Apply retention policy",
    "Aplicar política de conservación",
  ),
  "Legacy Retained Media Reference": translation(
    "Legacy Retained Media Reference",
    "Referencia heredada de medios conservados",
  ),
  "Cloud policy unverified": translation("Cloud policy unverified", "Política Cloud sin verificar"),
  "Legacy scan label: {status} (unverified)": translation(
    "Legacy scan label: {status} (unverified)",
    "Etiqueta heredada de análisis: {status} (sin verificar)",
  ),
  "Stored SHA-256 (unverified): {sha}": translation(
    "Stored SHA-256 (unverified): {sha}",
    "SHA-256 almacenado (sin verificar): {sha}",
  ),
  "Purging...": translation("Purging...", "Purgando..."),
  "Manual purge media": translation("Manual purge media", "Purgar medios manualmente"),
  "Purge retained evidence media?": translation(
    "Purge retained evidence media?",
    "¿Purgar los medios de evidencia conservados?",
  ),
  "Purge is unavailable until a trusted deletion workflow and relational retry state are configured.":
    translation(
      "Purge is unavailable until a trusted deletion workflow and relational retry state are configured.",
      "La purga no está disponible hasta que se configure un flujo de eliminación de confianza y un estado de reintento relacional.",
    ),
  "Purge media": translation("Purge media", "Purgar medios"),
  "No retained media reference in this snapshot": translation(
    "No retained media reference in this snapshot",
    "No hay referencia a medios conservados en esta instantánea",
  ),
  "Media analysis stays in the browser. Evidence retention is currently disabled because Cloud-managed role and deletion policies are not available.":
    translation(
      "Media analysis stays in the browser. Evidence retention is currently disabled because Cloud-managed role and deletion policies are not available.",
      "El análisis multimedia permanece en el navegador. La conservación de evidencias está desactivada porque no existen políticas Cloud gestionadas de roles y eliminación.",
    ),
  "Scanning & retaining...": translation("Scanning & retaining...", "Analizando y reteniendo..."),
  'Retain "{name}"': translation('Retain "{name}"', "Retener «{name}»"),
  "Uploading...": translation("Uploading...", "Subiendo..."),
  "Select & retain media": translation("Select & retain media", "Seleccionar y retener medios"),
  "Local file checks validate structure and SHA-256 only; they are not malware scanning. Cloud retention is disabled.":
    translation(
      "Local file checks validate structure and SHA-256 only; they are not malware scanning. Cloud retention is disabled.",
      "Las comprobaciones locales solo validan la estructura y el SHA-256; no realizan análisis de malware. La conservación Cloud está desactivada.",
    ),
  "Your role cannot modify retention policies.": translation(
    "Your role cannot modify retention policies.",
    "Tu rol no puede modificar las políticas de conservación.",
  ),
  "Enter a brief Legal Hold justification before applying.": translation(
    "Enter a brief Legal Hold justification before applying.",
    "Introduce una breve justificación de la retención legal antes de aplicarla.",
  ),
  "Retention policy updated to {policy}.": translation(
    "Retention policy updated to {policy}.",
    "Política de conservación actualizada a {policy}.",
  ),
  "Could not update retention policy.": translation(
    "Could not update retention policy.",
    "No se pudo actualizar la política de conservación.",
  ),
  "Your role cannot retain media in cloud storage.": translation(
    "Your role cannot retain media in cloud storage.",
    "Tu rol no puede conservar medios en el almacenamiento Cloud.",
  ),
  "Media passed file signature checks and was retained in the configured private storage.":
    translation(
      "Media passed file signature checks and was retained in the configured private storage.",
      "El medio superó las comprobaciones de firma y se retuvo en el almacenamiento privado configurado.",
    ),
  "Could not retain media file.": translation(
    "Could not retain media file.",
    "No se pudo retener el archivo multimedia.",
  ),
  "Only Admin or Lead Investigator roles can purge retained evidence.": translation(
    "Only Admin or Lead Investigator roles can purge retained evidence.",
    "Solo los roles de administrador o investigador principal pueden purgar evidencia retenida.",
  ),
  "Retained media permanently purged from private vault.": translation(
    "Retained media permanently purged from private vault.",
    "Medios retenidos purgados permanentemente del archivo privado.",
  ),
  "Record Human Disposition": translation(
    "Record Human Disposition",
    "Registrar disposición humana",
  ),
  Approve: translation("Approve", "Aprobar"),
  Reject: translation("Reject", "Rechazar"),
  Flag: translation("Flag", "Marcar"),
  Escalate: translation("Escalate", "Escalar"),
  "Closes the case with an approved reviewer disposition. This does not establish media authenticity.":
    translation(
      "Closes the case with an approved reviewer disposition. This does not establish media authenticity.",
      "Cierra el expediente con una disposición aprobada por el revisor. Esto no establece la autenticidad del medio.",
    ),
  "Closes the case with a rejected reviewer disposition. This does not establish that media is synthetic or manipulated.":
    translation(
      "Closes the case with a rejected reviewer disposition. This does not establish that media is synthetic or manipulated.",
      "Cierra el expediente con una disposición rechazada por el revisor. Esto no establece que el medio sea sintético o manipulado.",
    ),
  "Keeps case in Pending Review with flagged anomaly rationale.": translation(
    "Keeps case in Pending Review with flagged anomaly rationale.",
    "Mantiene el expediente en revisión pendiente con la justificación de la anomalía marcada.",
  ),
  "Escalates high-risk evidence for formal compliance or legal review.": translation(
    "Escalates high-risk evidence for formal compliance or legal review.",
    "Escala la evidencia de alto riesgo para una revisión formal de cumplimiento o legal.",
  ),
  "Analysts may Flag cases; Approve, Reject, and Escalate require Reviewer, Lead Investigator, or Admin role.":
    translation(
      "Analysts may Flag cases; Approve, Reject, and Escalate require Reviewer, Lead Investigator, or Admin role.",
      "Los analistas pueden marcar expedientes; aprobar, rechazar y escalar requieren el rol de revisor, investigador principal o administrador.",
    ),
  "Please enter reviewer rationale (at least 5 characters) for Reject, Flag, or Escalate.":
    translation(
      "Please enter reviewer rationale (at least 5 characters) for Reject, Flag, or Escalate.",
      "Introduce la justificación del revisor (al menos 5 caracteres) para rechazar, marcar o escalar.",
    ),
  'Review disposition "{decision}" recorded and synced.': translation(
    'Review disposition "{decision}" recorded and synced.',
    "Disposición de revisión «{decision}» registrada y sincronizada.",
  ),
  "Could not record review decision.": translation(
    "Could not record review decision.",
    "No se pudo registrar la decisión de revisión.",
  ),
  "Existing decision records are an unverified, owner-editable Storage snapshot.": translation(
    "Existing decision records are an unverified, owner-editable Storage snapshot.",
    "Los registros de decisiones existentes son una instantánea de Storage editable por el propietario y sin verificar.",
  ),
  "Your current role ({role}) can Flag cases for secondary inspection. Contact a workspace administrator to request an authorized role change.":
    translation(
      "Your current role ({role}) can Flag cases for secondary inspection. Contact a workspace administrator to request an authorized role change.",
      "Tu rol actual ({role}) puede marcar expedientes para una inspección secundaria. Contacta con un administrador del espacio para solicitar un cambio de rol autorizado.",
    ),
  "Disposition reason code": translation(
    "Disposition reason code",
    "Código de motivo de resolución",
  ),
  "Reviewer assessment": translation("Reviewer assessment", "Evaluación del revisor"),
  "Media quality concern": translation("Media quality concern", "Problema de calidad del medio"),
  "Context mismatch": translation("Context mismatch", "Contexto incompatible"),
  "Identity concern": translation("Identity concern", "Problema de identidad"),
  "Compliance escalation": translation("Compliance escalation", "Escalada de cumplimiento"),
  "Reviewer comments": translation("Reviewer comments", "Comentarios del revisor"),
  "Document reviewer observations and the rationale for this disposition...": translation(
    "Document reviewer observations and the rationale for this disposition...",
    "Documenta las observaciones del revisor y la justificación de esta resolución...",
  ),
  "Submit {decision} disposition": translation(
    "Submit {decision} disposition",
    "Enviar disposición: {decision}",
  ),
  "Stored Decision Snapshot ({count})": translation(
    "Stored Decision Snapshot ({count})",
    "Instantánea de decisiones almacenadas ({count})",
  ),
  "These legacy Storage records are editable by the case owner and are not an authoritative or append-only review history.":
    translation(
      "These legacy Storage records are editable by the case owner and are not an authoritative or append-only review history.",
      "Estos registros heredados de Storage pueden editarlos el propietario del expediente y no constituyen un historial de revisión autoritativo ni append-only.",
    ),
  "Status: {from} → {to}": translation("Status: {from} → {to}", "Estado: {from} → {to}"),
  "Reviewer: {name} ({role})": translation("Reviewer: {name} ({role})", "Revisor: {name} ({role})"),
  "No entries in the current snapshot": translation(
    "No entries in the current snapshot",
    "No hay entradas en la instantánea actual",
  ),
  "Review decision submission is disabled until trusted relational persistence is configured.":
    translation(
      "Review decision submission is disabled until trusted relational persistence is configured.",
      "El envío de decisiones de revisión está desactivado hasta que se configure una persistencia relacional de confianza.",
    ),
  "Your role does not allow running forensic analysis.": translation(
    "Your role does not allow running forensic analysis.",
    "Tu rol no permite ejecutar análisis forenses.",
  ),
  "Browser-local sampling complete. The outcome remains inconclusive.": translation(
    "Browser-local sampling complete. The outcome remains inconclusive.",
    "Muestreo local completado. El resultado sigue siendo inconcluso.",
  ),
  "Forensic scan could not complete.": translation(
    "Forensic scan could not complete.",
    "El análisis forense no pudo completarse.",
  ),
  "Released local preview file and temporary object URL; session results remain.": translation(
    "Released local preview file and temporary object URL; session results remain.",
    "Se liberó el archivo de vista previa local y la URL temporal; los resultados de sesión permanecen.",
  ),
  "Forensic report saved to case vault (raw media kept on-device).": translation(
    "Forensic report saved to case vault (raw media kept on-device).",
    "Informe forense guardado en el archivo del expediente (los medios originales permanecen en el dispositivo).",
  ),
  "Could not save forensic report.": translation(
    "Could not save forensic report.",
    "No se pudo guardar el informe forense.",
  ),
  "Checking file size, type, and signature...": translation(
    "Checking file size, type, and signature...",
    "Comprobando tamaño, tipo y firma del archivo...",
  ),
  "Checking media duration and resolution...": translation(
    "Checking media duration and resolution...",
    "Comprobando duración y resolución del medio...",
  ),
  "Sampling media locally in this browser...": translation(
    "Sampling media locally in this browser...",
    "Muestreando el medio localmente en este navegador...",
  ),
  "Assessing technical signal quality...": translation(
    "Assessing technical signal quality...",
    "Evaluando la calidad técnica de la señal...",
  ),
  "Assessing local face-sampling coverage...": translation(
    "Assessing local face-sampling coverage...",
    "Evaluando la cobertura local de muestreo facial...",
  ),
  "Acquiring experimental facial RGB observations...": translation(
    "Acquiring experimental facial RGB observations...",
    "Adquiriendo observaciones experimentales RGB faciales...",
  ),
  "Processing the experimental optical signal...": translation(
    "Processing the experimental optical signal...",
    "Procesando la señal óptica experimental...",
  ),
  "Mapping samples to media timestamps...": translation(
    "Mapping samples to media timestamps...",
    "Relacionando muestras con marcas de tiempo del medio...",
  ),
  "Finalizing an inconclusive, explainable report...": translation(
    "Finalizing an inconclusive, explainable report...",
    "Finalizando un informe inconcluso y explicable...",
  ),
  "On-Device Signal Sampler": translation(
    "On-Device Signal Sampler",
    "Muestreador de señales en el dispositivo",
  ),
  "Browser-local media": translation("Browser-local media", "Medios locales del navegador"),
  "Raw media is processed locally by this workflow and is not uploaded. Structural checks are not malware scanning; results are exploratory and always inconclusive.":
    translation(
      "Raw media is processed locally by this workflow and is not uploaded. Structural checks are not malware scanning; results are exploratory and always inconclusive.",
      "Los medios originales se procesan localmente en este flujo y no se suben. Las comprobaciones estructurales no son análisis de malware; los resultados son exploratorios y siempre inconclusos.",
    ),
  "Analyze local media": translation("Analyze local media", "Analizar medios locales"),
  "Temporary media preview released · session report preserved in browser memory": translation(
    "Temporary media preview released · session report preserved in browser memory",
    "Vista previa temporal liberada · informe de sesión conservado en memoria del navegador",
  ),
  "Re-run scan": translation("Re-run scan", "Repetir análisis"),
  "Release preview file": translation("Release preview file", "Liberar archivo de vista previa"),
  "Clear local media": translation("Clear local media", "Borrar medios locales"),
  "Local media preview": translation("Local media preview", "Vista previa local del medio"),
  "Local preview only. Closing or clearing this selection releases its temporary object URL.":
    translation(
      "Local preview only. Closing or clearing this selection releases its temporary object URL.",
      "Solo vista previa local. Cerrar o borrar esta selección libera su URL temporal.",
    ),
  "Forensic analysis progress": translation(
    "Forensic analysis progress",
    "Progreso del análisis forense",
  ),
  "Cancel analysis": translation("Cancel analysis", "Cancelar análisis"),
  "Structural check: {status} · not malware-scanned": translation(
    "Structural check: {status} · not malware-scanned",
    "Comprobación estructural: {status} · no se ha analizado contra malware",
  ),
  "Exploratory measurements only": translation(
    "Exploratory measurements only",
    "Solo mediciones exploratorias",
  ),
  "These browser-derived values are not validated forensic findings and must not be used to infer authenticity, identity, or physiological state. Human expert review and validated tools are required.":
    translation(
      "These browser-derived values are not validated forensic findings and must not be used to infer authenticity, identity, or physiological state. Human expert review and validated tools are required.",
      "Estos valores derivados en el navegador no son hallazgos forenses validados y no deben usarse para inferir autenticidad, identidad ni estado fisiológico. Se requiere revisión experta humana y herramientas validadas.",
    ),
  "Save report to case": translation("Save report to case", "Guardar informe en el expediente"),
  "Raw media previews and decoded frame/audio buffers stay browser-local and are released on clear, case switch, or unload; this completed report and evidence bundle exist in browser session memory only until downloaded as PDF or JSON (no retention duration or remote deletion schedule applies).":
    translation(
      "Raw media previews and decoded frame/audio buffers stay browser-local and are released on clear, case switch, or unload; this completed report and evidence bundle exist in browser session memory only until downloaded as PDF or JSON (no retention duration or remote deletion schedule applies).",
      "Las vistas previas originales y los búferes decodificados permanecen locales al navegador y se liberan al borrar, cambiar de expediente o salir; este informe y paquete de evidencias existen solo en memoria de sesión hasta descargarse como PDF o JSON (no existe una duración de conservación ni una programación remota de eliminación).",
    ),
  "Average video luminance": translation("Average video luminance", "Luminancia media del vídeo"),
  "Mean sampled pixel luminance (0–255).": translation(
    "Mean sampled pixel luminance (0–255).",
    "Luminancia media de píxeles muestreados (0–255).",
  ),
  "Average frame edge difference": translation(
    "Average frame edge difference",
    "Diferencia media de bordes entre fotogramas",
  ),
  "Mean sampled neighboring-pixel luminance difference.": translation(
    "Mean sampled neighboring-pixel luminance difference.",
    "Diferencia media de luminancia entre píxeles vecinos muestreados.",
  ),
  "Normalized-window activity correlation": translation(
    "Normalized-window activity correlation",
    "Correlación de actividad por ventanas normalizadas",
  ),
  "Pearson correlation by normalized window index only. Source timestamps and track offsets are not aligned; this is not an AV-sync test.":
    translation(
      "Pearson correlation by normalized window index only. Source timestamps and track offsets are not aligned; this is not an AV-sync test.",
      "Correlación de Pearson solo por índice normalizado de ventana. Las marcas fuente y los desplazamientos de pista no están alineados; no es una prueba de sincronización AV.",
    ),
  "Sampled audio RMS range": translation(
    "Sampled audio RMS range",
    "Rango RMS de audio muestreado",
  ),
  "Approximate max-to-min RMS ratio where audio decoding was available; not SNR.": translation(
    "Approximate max-to-min RMS ratio where audio decoding was available; not SNR.",
    "Relación aproximada máximo/mínimo de RMS cuando el audio pudo decodificarse; no es SNR.",
  ),
  "Technical quality gates": translation(
    "Technical quality gates",
    "Controles técnicos de calidad",
  ),
  "Quality warnings describe input suitability only. Missing or weak signals are not evidence of manipulation. Native frame rate and source-clock alignment are unavailable; face sampling geometry and coverage are reported separately when available. Rule set: {rules}.":
    translation(
      "Quality warnings describe input suitability only. Missing or weak signals are not evidence of manipulation. Native frame rate and source-clock alignment are unavailable; face sampling geometry and coverage are reported separately when available. Rule set: {rules}.",
      "Las advertencias de calidad describen únicamente la idoneidad de entrada. Las señales ausentes o débiles no son evidencia de manipulación. La frecuencia nativa y la alineación del reloj de origen no están disponibles; la geometría y cobertura del muestreo facial se informan por separado cuando están disponibles. Conjunto de reglas: {rules}.",
    ),
  "AV synchronization: unavailable (not measured)": translation(
    "AV synchronization: unavailable (not measured)",
    "Sincronización AV: no disponible (no medida)",
  ),
  "No validated physiological rPPG estimate is available; experimental optical evidence may be reported separately.":
    translation(
      "No validated physiological rPPG estimate is available; experimental optical evidence may be reported separately.",
      "No hay una estimación fisiológica rPPG validada disponible; la evidencia óptica experimental puede informarse por separado.",
    ),
  "rPPG acquisition": translation("rPPG acquisition", "Adquisición rPPG"),
  "Experimental optical acquisition; no physiological estimate": translation(
    "Experimental optical acquisition; no physiological estimate",
    "Adquisición óptica experimental; sin estimación fisiológica",
  ),
  "Valid frames": translation("Valid frames", "Fotogramas válidos"),
  "Effective sample rate": translation("Effective sample rate", "Frecuencia efectiva de muestreo"),
  "Usable duration": translation("Usable duration", "Duración utilizable"),
  "ROI pixel coverage": translation("ROI pixel coverage", "Cobertura de píxeles de la ROI"),
  "Interpolation gap integrity": translation(
    "Interpolation gap integrity",
    "Integridad de brechas de interpolación",
  ),
  "ROI integrity": translation("ROI integrity", "Integridad de la ROI"),
  "Illumination stability": translation("Illumination stability", "Estabilidad de iluminación"),
  "Motion assessment": translation("Motion assessment", "Evaluación del movimiento"),
  "Spatial ROI stability": translation("Spatial ROI stability", "Estabilidad espacial de la ROI"),
  "Normalized face-box geometry; no motion-cause or identity inference": translation(
    "Normalized face-box geometry; no motion-cause or identity inference",
    "Geometría normalizada del recuadro facial; no se infieren causas de movimiento ni identidad",
  ),
  "Spatial assessment available": translation(
    "Spatial assessment available",
    "Evaluación espacial disponible",
  ),
  "Spatial assessment limited": translation(
    "Spatial assessment limited",
    "Evaluación espacial limitada",
  ),
  "Spatial quality insufficient": translation(
    "Spatial quality insufficient",
    "Calidad espacial insuficiente",
  ),
  "Spatial assessment unavailable": translation(
    "Spatial assessment unavailable",
    "Evaluación espacial no disponible",
  ),
  "Spatial sample coverage": translation(
    "Spatial sample coverage",
    "Cobertura de muestras espaciales",
  ),
  "Forehead ROI": translation("Forehead ROI", "ROI de la frente"),
  "Cheek ROI": translation("Cheek ROI", "ROI de la mejilla"),
  "Selected frames": translation("Selected frames", "Fotogramas seleccionados"),
  "Mean adjacent-frame displacement": translation(
    "Mean adjacent-frame displacement",
    "Desplazamiento medio entre fotogramas adyacentes",
  ),
  "Maximum adjacent-frame displacement": translation(
    "Maximum adjacent-frame displacement",
    "Desplazamiento máximo entre fotogramas adyacentes",
  ),
  "Maximum cumulative displacement": translation(
    "Maximum cumulative displacement",
    "Desplazamiento acumulado máximo",
  ),
  "Maximum ROI size change": translation(
    "Maximum ROI size change",
    "Cambio máximo del tamaño de la ROI",
  ),
  "ROI diagonals": translation("ROI diagonals", "diagonales de la ROI"),
  "Non-overlapping transitions": translation(
    "Non-overlapping transitions",
    "Transiciones sin superposición",
  ),
  "Non-overlapping from initial ROI": translation(
    "Non-overlapping from initial ROI",
    "Fotogramas sin superposición con la ROI inicial",
  ),
  "Frame observations": translation("Frame observations", "Observaciones de fotogramas"),
  "Region switches": translation("Region switches", "Cambios de región"),
  "No-face frames": translation("No-face frames", "Fotogramas sin rostro"),
  "Multiple-face frames": translation("Multiple-face frames", "Fotogramas con varios rostros"),
  "Invalid geometry frames": translation(
    "Invalid geometry frames",
    "Fotogramas con geometría no válida",
  ),
  "Invalid timestamp frames": translation(
    "Invalid timestamp frames",
    "Fotogramas con marca de tiempo no válida",
  ),
  "Invalid sequence frames": translation(
    "Invalid sequence frames",
    "Fotogramas con secuencia no válida",
  ),
  "Normalized ROI displacement is descriptive; it cannot tell whether changes came from the subject, camera, framing, or another cause.":
    translation(
      "Normalized ROI displacement is descriptive; it cannot tell whether changes came from the subject, camera, framing, or another cause.",
      "El desplazamiento normalizado de la ROI es descriptivo; no permite saber si los cambios provienen del sujeto, la cámara, el encuadre u otra causa.",
    ),
  "Face landmarks remain in the browser; only aggregate measurements are included.": translation(
    "Face landmarks remain in the browser; only aggregate measurements are included.",
    "Los puntos faciales permanecen en el navegador; solo se incluyen mediciones agregadas.",
  ),
  "Candidate ROI geometry": translation("Candidate ROI geometry", "Geometría de ROI candidata"),
  "ROI temporal continuity": translation(
    "ROI temporal continuity",
    "Continuidad temporal de la ROI",
  ),
  "No valid optical channel observations are available for visualization.": translation(
    "No valid optical channel observations are available for visualization.",
    "No hay observaciones válidas de canales ópticos disponibles para visualización.",
  ),
  "Time-series of acquired red, green, and blue facial ROI channel means": translation(
    "Time-series of acquired red, green, and blue facial ROI channel means",
    "Serie temporal de las medias adquiridas de los canales rojo, verde y azul de la ROI facial",
  ),
  "Acquisition notice": translation("Acquisition notice", "Aviso de adquisición"),
  "Acquisition frame audit: {rejected} rejected of {total} frames": translation(
    "Acquisition frame audit: {rejected} rejected of {total} frames",
    "Auditoría de fotogramas de adquisición: {rejected} rechazados de {total} fotogramas",
  ),
  "No rejected frame observations were recorded.": translation(
    "No rejected frame observations were recorded.",
    "No se registraron observaciones de fotogramas rechazadas.",
  ),
  "Rejected frame observations": translation(
    "Rejected frame observations",
    "Observaciones de fotogramas rechazados",
  ),
  "Rejected frame table scroll area": translation(
    "Rejected frame table scroll area",
    "Área desplazable de la tabla de fotogramas rechazados",
  ),
  "Capture sequence": translation("Capture sequence", "Secuencia de captura"),
  "Actual timestamp": translation("Actual timestamp", "Marca de tiempo real"),
  Reason: translation("Reason", "Motivo"),
  "No rejection reason was recorded.": translation(
    "No rejection reason was recorded.",
    "No se registró ningún motivo de rechazo.",
  ),
  "Rejected frame pages": translation("Rejected frame pages", "Páginas de fotogramas rechazados"),
  "rPPG signal processing": translation("rPPG signal processing", "Procesamiento de señal rPPG"),
  "Experimental spectrum; no BPM or physiological estimate": translation(
    "Experimental spectrum; no BPM or physiological estimate",
    "Espectro experimental; sin BPM ni estimación fisiológica",
  ),
  "Effective input rate": translation("Effective input rate", "Frecuencia efectiva de entrada"),
  "Analysis duration": translation("Analysis duration", "Duración del análisis"),
  "Frequency resolution": translation("Frequency resolution", "Resolución de frecuencia"),
  "Dominant component": translation("Dominant component", "Componente dominante"),
  "Processed optical signal": translation("Processed optical signal", "Señal óptica procesada"),
  "Experimental spectrum": translation("Experimental spectrum", "Espectro experimental"),
  "No processed signal or supported spectrum is available.": translation(
    "No processed signal or supported spectrum is available.",
    "No hay una señal procesada ni un espectro compatible disponibles.",
  ),
  "Processed rPPG optical signal trace": translation(
    "Processed rPPG optical signal trace",
    "Traza procesada de la señal óptica rPPG",
  ),
  "Experimental rPPG frequency-domain spectrum": translation(
    "Experimental rPPG frequency-domain spectrum",
    "Espectro experimental en frecuencia rPPG",
  ),
  "Video brightness screen:": translation(
    "Video brightness screen:",
    "Pantalla de brillo del vídeo:",
  ),
  "Mean sampled frame-to-frame pixel change:": translation(
    "Mean sampled frame-to-frame pixel change:",
    "Cambio medio de píxeles muestreado entre fotogramas:",
  ),
  "{percent}% normalized pixel change": translation(
    "{percent}% normalized pixel change",
    "{percent} % de cambio normalizado de píxeles",
  ),
  "Audio decoded: {status}": translation("Audio decoded: {status}", "Audio decodificado: {status}"),
  available: translation("available", "disponible"),
  unavailable: translation("unavailable", "no disponible"),
  "Audio duration:": translation("Audio duration:", "Duración del audio:"),
  "{seconds}s": translation("{seconds}s", "{seconds} s"),
  "Audio clipping sample fraction:": translation(
    "Audio clipping sample fraction:",
    "Fracción de muestras de recorte de audio:",
  ),
  "{percent}%": translation("{percent}%", "{percent} %"),
  "Silent-window fraction:": translation(
    "Silent-window fraction:",
    "Fracción de ventanas silenciosas:",
  ),
  "Browser face-sampling foundation": translation(
    "Browser face-sampling foundation",
    "Base de muestreo facial del navegador",
  ),
  "MediaPipe face geometry is technical sampling only. It does not identify a person or indicate authenticity or manipulation.":
    translation(
      "MediaPipe face geometry is technical sampling only. It does not identify a person or indicate authenticity or manipulation.",
      "La geometría facial de MediaPipe es solo muestreo técnico. No identifica a una persona ni indica autenticidad o manipulación.",
    ),
  "Processor:": translation("Processor:", "Procesador:"),
  "Successful samples:": translation("Successful samples:", "Muestras exitosas:"),
  "Visible-face samples:": translation("Visible-face samples:", "Muestras con rostro visible:"),
  "Landmark coverage:": translation("Landmark coverage:", "Cobertura de puntos faciales:"),
  "Timestamp gaps: {count}": translation(
    "Timestamp gaps: {count}",
    "Vacíos de marcas de tiempo: {count}",
  ),
  "Missing observations: {count}": translation(
    "Missing observations: {count}",
    "Observaciones faltantes: {count}",
  ),
  "Normalized-window activity comparison": translation(
    "Normalized-window activity comparison",
    "Comparación de actividad por ventanas normalizadas",
  ),
  "Series share normalized window indices only. Audio times are decoded-buffer-relative; the original audio offset and alignment with video timestamps are unknown. This is not synchronization evidence.":
    translation(
      "Series share normalized window indices only. Audio times are decoded-buffer-relative; the original audio offset and alignment with video timestamps are unknown. This is not synchronization evidence.",
      "Las series solo comparten índices normalizados de ventana. Los tiempos de audio son relativos al búfer decodificado; el desplazamiento original y la alineación con las marcas de vídeo son desconocidos. Esto no es evidencia de sincronización.",
    ),
  "Audio energy (buffer-relative; original offset unknown)": translation(
    "Audio energy (buffer-relative; original offset unknown)",
    "Energía de audio (relativa al búfer; desplazamiento original desconocido)",
  ),
  "Video frame pixel difference": translation(
    "Video frame pixel difference",
    "Diferencia de píxeles entre fotogramas",
  ),
  "Sample timeline ({count} windows)": translation(
    "Sample timeline ({count} windows)",
    "Cronología de muestras ({count} ventanas)",
  ),
  "Seek local media to {seconds} seconds": translation(
    "Seek local media to {seconds} seconds",
    "Ir a los {seconds} segundos del medio local",
  ),
  "Audio {audio} · Pixel change {pixel}": translation(
    "Audio {audio} · Pixel change {pixel}",
    "Audio {audio} · Cambio de píxeles {pixel}",
  ),
  "Video source time {video}s · audio bucket time {audio}": translation(
    "Video source time {video}s · audio bucket time {audio}",
    "Tiempo fuente del vídeo {video} s · tiempo de segmento de audio {audio}",
  ),
  "No signal sample recorded yet": translation(
    "No signal sample recorded yet",
    "Aún no se ha registrado ninguna muestra de señal",
  ),
  "Upload a local video with audio and video streams to inspect exploratory browser measurements.":
    translation(
      "Upload a local video with audio and video streams to inspect exploratory browser measurements.",
      "Carga un vídeo local con flujos de audio y vídeo para inspeccionar mediciones exploratorias del navegador.",
    ),
  "A previously saved report used unsupported authenticity metrics and is hidden. Re-run sampling to create a current report.":
    translation(
      "A previously saved report used unsupported authenticity metrics and is hidden. Re-run sampling to create a current report.",
      "Un informe guardado anteriormente usó métricas de autenticidad no admitidas y está oculto. Repite el muestreo para crear un informe actual.",
    ),
  "Uploaded media": translation("Uploaded media", "Archivo subido"),
  "Live capture": translation("Live capture", "Captura en vivo"),
  "Live browser media screening": translation(
    "Live browser media screening",
    "Monitoreo de medios en vivo en el navegador",
  ),
  "Acquire live camera/microphone or user-authorized browser tab/screen capture strictly inside this browser. No live video, audio, or face observations leave your device.":
    translation(
      "Acquire live camera/microphone or user-authorized browser tab/screen capture strictly inside this browser. No live video, audio, or face observations leave your device.",
      "Captura cámara/micrófono o pestaña/pantalla autorizada estrictamente en este navegador. Ningún vídeo, audio u observación facial sale del dispositivo.",
    ),
  "Camera & microphone": translation("Camera & microphone", "Cámara y micrófono"),
  "Browser tab / screen": translation("Browser tab / screen", "Pestaña / pantalla"),
  "Camera & microphone uses navigator.mediaDevices.getUserMedia with explicit permission and optional device selection.":
    translation(
      "Camera & microphone uses navigator.mediaDevices.getUserMedia with explicit permission and optional device selection.",
      "Cámara y micrófono usa navigator.mediaDevices.getUserMedia con permiso explícito y selección opcional de dispositivo.",
    ),
  "Tab or screen capture uses navigator.mediaDevices.getDisplayMedia. Audio depends on browser and sharing permissions. Native Zoom, Teams, or Meet bots are not integrated.":
    translation(
      "Tab or screen capture uses navigator.mediaDevices.getDisplayMedia. Audio depends on browser and sharing permissions. Native Zoom, Teams, or Meet bots are not integrated.",
      "La captura de pestaña o pantalla usa navigator.mediaDevices.getDisplayMedia. El audio depende del navegador y del permiso concedido. No se integran bots nativos de Zoom, Teams ni Meet.",
    ),
  "Camera device": translation("Camera device", "Dispositivo de cámara"),
  "Microphone device": translation("Microphone device", "Dispositivo de micrófono"),
  "Default system device": translation("Default system device", "Dispositivo predeterminado"),
  "Refresh devices": translation("Refresh devices", "Actualizar dispositivos"),
  "Include live audio monitoring when permitted": translation(
    "Include live audio monitoring when permitted",
    "Incluir monitoreo de audio en vivo si está permitido",
  ),
  "Run local MediaPipe face geometry sampler on live video frames": translation(
    "Run local MediaPipe face geometry sampler on live video frames",
    "Ejecutar muestreador local de geometría facial MediaPipe en fotogramas en vivo",
  ),
  "I authorize on-device browser media capture; raw frames and audio stay in local browser RAM and are never uploaded.":
    translation(
      "I authorize on-device browser media capture; raw frames and audio stay in local browser RAM and are never uploaded.",
      "Autorizo la captura local en este navegador; los fotogramas y el audio permanecen en la memoria del navegador y nunca se suben.",
    ),
  "Start live screening": translation("Start live screening", "Iniciar captura en vivo"),
  "Requesting browser permission...": translation(
    "Requesting browser permission...",
    "Solicitando permiso del navegador...",
  ),
  Pause: translation("Pause", "Pausar"),
  Resume: translation("Resume", "Reanudar"),
  "Stop & finalize report": translation("Stop & finalize report", "Detener y finalizar informe"),
  "Cancel & discard": translation("Cancel & discard", "Cancelar y descartar"),
  "Restart session": translation("Restart session", "Reiniciar sesión"),
  "Local live preview — never uploaded": translation(
    "Local live preview — never uploaded",
    "Vista previa local en vivo — nunca se sube",
  ),
  "Live monitoring status": translation("Live monitoring status", "Estado del monitoreo en vivo"),
  "Active source": translation("Active source", "Fuente activa"),
  "Elapsed duration": translation("Elapsed duration", "Duración transcurrida"),
  "Sampled frames": translation("Sampled frames", "Fotogramas muestreados"),
  "Dropped (backpressure)": translation("Dropped (backpressure)", "Descartados (contrapresión)"),
  "Timestamp gaps": translation("Timestamp gaps", "Huecos temporales"),
  "Processing latency": translation("Processing latency", "Latencia de procesamiento"),
  Throughput: translation("Throughput", "Rendimiento"),
  "Pretrained screening models": translation(
    "Pretrained screening models",
    "Modelos preentrenados",
  ),
  "Visual deepfake classifier": translation(
    "Visual deepfake classifier",
    "Clasificador visual de deepfakes",
  ),
  "Audio spoof classifier": translation(
    "Audio spoof classifier",
    "Clasificador de audio sintético",
  ),
  "Live signal telemetry (Audio RMS vs Visual Motion)": translation(
    "Live signal telemetry (Audio RMS vs Visual Motion)",
    "Telemetría de señal en vivo (RMS de audio vs. movimiento visual)",
  ),
  "Recent live stream readings": translation(
    "Recent live stream readings",
    "Lecturas recientes del flujo en vivo",
  ),
  "Streaming telemetry waiting for initial frames...": translation(
    "Streaming telemetry waiting for initial frames...",
    "Esperando los primeros fotogramas de telemetría...",
  ),
  "Audio track unavailable in live stream": translation(
    "Audio track unavailable in live stream",
    "Pista de audio no disponible en la captura en vivo",
  ),
} as const satisfies Record<string, Translations>;

export type WorkspaceCopyKey = keyof typeof COPY;

export function workspaceText(
  language: SupportedLanguage,
  key: WorkspaceCopyKey,
  values?: Record<string, string | number>,
): string {
  let text = COPY[key][language];
  for (const [name, value] of Object.entries(values ?? {})) {
    text = text.split(`{${name}}`).join(String(value));
  }
  return text;
}

const CASE_STATUS_COPY_KEYS: Record<CaseStatus, WorkspaceCopyKey> = {
  OPEN: "Open",
  ANALYZING: "Analyzing",
  PENDING_REVIEW: "Pending review",
  CLOSED: "Closed",
};

const RETENTION_POLICY_COPY_KEYS: Record<RetentionPolicy, WorkspaceCopyKey> = {
  ZERO_RETENTION: "Zero-Retention (On-device only)",
  "30_DAYS": "30-Day Retention Deadline (not scheduled)",
  "90_DAYS": "90-Day Retention Deadline (not scheduled)",
  "1_YEAR": "1-Year Retention Deadline (not scheduled)",
  LEGAL_HOLD: "Legal Hold label (not enforced)",
};

export function getLocalizedCaseStatusLabel(
  status: CaseStatusFilter,
  language: SupportedLanguage,
): string {
  return workspaceText(language, status === "ALL" ? "All cases" : CASE_STATUS_COPY_KEYS[status]);
}

export function getLocalizedRetentionPolicyLabel(
  policy: RetentionPolicy,
  language: SupportedLanguage,
): string {
  return workspaceText(language, RETENTION_POLICY_COPY_KEYS[policy]);
}

const ROLE_COPY_KEYS: Record<UserRole, { label: WorkspaceCopyKey; description: WorkspaceCopyKey }> =
  {
    ADMIN: {
      label: "Admin",
      description:
        "Full platform governance, retention overrides, media purge, and final review authority.",
    },
    LEAD_INVESTIGATOR: {
      label: "Lead Investigator",
      description:
        "Leads forensic investigations, finalizes dispositions, and manages case retention.",
    },
    REVIEWER: {
      label: "Reviewer",
      description:
        "Evaluates forensic dossiers, approves/rejects/escalates cases, and configures retention.",
    },
    ANALYST: {
      label: "Analyst",
      description:
        "Creates cases, executes on-device forensic scans, flags anomalies, and exports reports.",
    },
  };

export function getLocalizedRoleMeta(role: UserRole, language: SupportedLanguage) {
  const meta = getRoleMeta(role);
  const copy = ROLE_COPY_KEYS[role];
  return {
    ...meta,
    label: workspaceText(language, copy.label),
    description: workspaceText(language, copy.description),
  };
}
