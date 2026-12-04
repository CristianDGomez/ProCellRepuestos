# ⚡ ProCellRepuestos — Sistema de Gestión de Stock Único & POS Offline

**ProCellRepuestos** es una plataforma web ligera, rápida y autocontenida diseñada para centralizar el inventario, punto de venta y actualización dinámica de precios de repuestos y accesorios para telefonía móvil (con conversión **USD → ARS**), operando **100% sin conexión a internet**.

---

## 🎯 Propósito del Proyecto

Nacido como la columna vertebral operativa de **ProCellRepuestos** (*Loc. 190 - Av. Corrientes 2174*), este proyecto implementa el concepto de **Stock Único**: una sola fuente de verdad donde conviven módulos, baterías, flex, pines de carga y accesorios, eliminando planillas duplicadas y asegurando que el saldo en pantalla coincida en tiempo real con el mostrador.

---

## 🚀 Características Principales

* **Stock Único Centralizado:** Registro maestro por SKU o código de barras con compatibilidad de modelo, ubicación física, stock disponible y alertas automáticas de stock crítico para reposición.
* **Conversión Cambiaria en Tiempo Real (USD → ARS):** Actualización instantánea de la cotización del dólar desde la barra superior para recalcular costos de repuestos, precios de venta al público/gremio y valuación total del inventario.
* **Arquitectura 100% Offline (Zero-Dependencies):** Desarrollado en HTML5, CSS3 y Vanilla JavaScript puro en un único archivo ejecutable, sin depender de servidores externos ni sufrir caídas por falta de internet en el local.
* **Integración Nativa con Excel (`.csv`):**
  * Descarga de plantilla estructurada para carga inicial de repuestos y accesorios.
  * Importación masiva mediante selección o arrastrar y soltar (*Drag & Drop*) con actualización inteligente por SKU.
  * Exportación de inventario valuado y reportes de movimientos listos para abrir en Excel.
* **Punto de Venta (POS) y Control de Movimientos:** Registro ágil de ventas (egresos) y compras/reposiciones (ingresos) con descuento automático de existencias e historial de trazabilidad.
* **Persistencia Local:** Guardado automático en el navegador (`localStorage`) para mantener los datos seguros entre turnos y sesiones.

---

## 🛠️ Stack Tecnológico

* **Frontend:** HTML5 Semántico, CSS3 (Grid / Flexbox / Variables CSS), JavaScript (ES6+).
* **Procesamiento de Datos:** Parser CSV nativo con soporte UTF-8 para compatibilidad directa con Microsoft Excel.
* **Almacenamiento:** Web Storage API (`localStorage`).

---

## 📂 Estructura Sugerida del Repositorio

```text
ProCellRepuestos/
├── index.html          # Aplicación principal (Stock Único + POS Offline)
├── data/               # Plantillas CSV de ejemplo y respaldos de inventario
├── docs/               # Reglas de codificación SKU y flujo operativo del local
└── README.md           # Documentación del proyecto
```

---

## 💻 Cómo usarlo localmente

1. Descarga o clona este repositorio en tu computadora:
   ```bash
   git clone https://github.com/CristianDGomez/ProCellRepuestos.git
   ```
2. Abre el archivo `index.html` directamente en tu navegador (Chrome, Edge o Brave).
3. Configura la cotización del día, importa tu catálogo base en `.csv` o comienza a cargar tus SKUs para operar al instante.