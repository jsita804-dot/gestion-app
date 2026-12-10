import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
    getFirestore,
    collection,
    doc,
    addDoc,
    updateDoc,
    deleteDoc,
    onSnapshot,
    query,
    orderBy
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
    apiKey: "AIzaSyCJqQ7kEDwWiu6u1RvkYvONJflml5tdhHc",
    authDomain: "almacen-practica.firebaseapp.com",
    projectId: "almacen-practica",
    storageBucket: "almacen-practica.firebasestorage.app",
    messagingSenderId: "417973014016",
    appId: "1:417973014016:web:cd70661d409af6ac5cd2e5",
    measurementId: "G-KND5NX1ZR0"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

let inventoryCache = [];
let categoriesCache = [];
let movementsCache = [];
let currentSectionId = 'home';

if (document.querySelector('.dashboard')) {
    const savedUser = sessionStorage.getItem('currentUser');
    if (savedUser) {
        const currentUser = JSON.parse(savedUser);
        document.getElementById('user-info').textContent = `${currentUser.username} - ${currentUser.role}`;
    } else {
        document.getElementById('user-info').textContent = `almacen - Encargado de Almacén`;
    }

    const today = new Date().toISOString().split('T')[0];
    document.getElementById('header-date').textContent = `Fecha: ${today}`;

    bindNavigationEvents();
    bindFormAndActionEvents();
    subscribeToFirestore();
}

function subscribeToFirestore() {
    onSnapshot(collection(db, "categories"), (snapshot) => {
        categoriesCache = snapshot.docs.map(d => ({ id: d.id, name: d.data().name }));
        categoriesCache.sort((a, b) => a.name.localeCompare(b.name));
        populateCategorySelects();
        if (currentSectionId === 'manage-categories') renderCategoriesTable();
    }, (err) => {
        console.error("Error escuchando categories:", err);
    });

    onSnapshot(collection(db, "equipment"), (snapshot) => {
        inventoryCache = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        updateDashboardStats();
        refreshActiveSection();
    }, (err) => {
        console.error("Error escuchando equipment:", err);
    });

    const movQuery = query(collection(db, "movements"), orderBy("createdAt", "desc"));
    onSnapshot(movQuery, (snapshot) => {
        movementsCache = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        if (currentSectionId === 'disposal-equipment') renderDisposalsTable();
        if (currentSectionId === 'reports') renderReports();
    }, (err) => {
        console.error("Error escuchando movements:", err);
    });
}

function bindNavigationEvents() {
    document.querySelectorAll('.menu-item').forEach(item => {
        item.addEventListener('click', (e) => {
            e.preventDefault();
            showSection(item.dataset.section, item.dataset.title, item);
        });
    });

    document.getElementById('logoutTrigger').addEventListener('click', () => {
        document.getElementById('logoutModal').classList.add('active');
    });

    document.getElementById('cancelLogoutBtn').addEventListener('click', () => {
        document.getElementById('logoutModal').classList.remove('active');
    });

    document.getElementById('confirmLogoutBtn').addEventListener('click', () => {
        sessionStorage.removeItem('currentUser');
        window.location.href = "index.html";
    });
}

function bindFormAndActionEvents() {
    document.getElementById('form-equipment').addEventListener('submit', saveEquipment);
    document.getElementById('form-input-stock').addEventListener('submit', registerEquipmentInput);
    document.getElementById('form-output-stock').addEventListener('submit', registerEquipmentOutput);
    document.getElementById('form-category').addEventListener('submit', saveCategory);
    document.getElementById('form-disposal').addEventListener('submit', registerEquipmentDisposal);

    document.getElementById('search-input').addEventListener('input', renderInventoryTable);
    document.getElementById('search-status').addEventListener('change', renderInventoryTable);

    document.getElementById('btnExportExcel').addEventListener('click', exportReportExcel);
    document.getElementById('btnExportPDF').addEventListener('click', () => window.print());

    document.getElementById('table-update-status').addEventListener('click', async (e) => {
        const btn = e.target.closest('button[data-id][data-status]');
        if (!btn) return;
        await changeItemStatus(btn.dataset.id, btn.dataset.status);
    });

    document.getElementById('table-categories').addEventListener('click', async (e) => {
        const btn = e.target.closest('button[data-cat-id][data-cat-name]');
        if (!btn) return;
        await editCategory(btn.dataset.catId, btn.dataset.catName);
    });
}

function showSection(sectionId, titleText, element) {
    currentSectionId = sectionId;
    document.querySelectorAll('.section').forEach(s => s.style.display = 'none');
    const targetSection = document.getElementById(`section-${sectionId}`);
    if (targetSection) targetSection.style.display = 'block';
    document.getElementById('page-title').textContent = titleText;

    if (element) {
        document.querySelectorAll('.menu-item').forEach(m => m.classList.remove('active'));
        element.classList.add('active');
    }

    const today = new Date().toISOString().split('T')[0];
    if (sectionId === 'equipment-inputs' && !document.getElementById('input-date').value) {
        document.getElementById('input-date').value = today;
    }
    if (sectionId === 'equipment-outputs' && !document.getElementById('output-date').value) {
        document.getElementById('output-date').value = today;
    }
    if (sectionId === 'disposal-equipment' && !document.getElementById('disposal-date').value) {
        document.getElementById('disposal-date').value = today;
    }

    refreshActiveSection();
}

function refreshActiveSection() {
    if (currentSectionId === 'home') updateDashboardStats();
    if (currentSectionId === 'register-equipment') populateCategorySelects();
    if (currentSectionId === 'update-status') renderUpdateStatusTable();
    if (currentSectionId === 'query-inventory') renderInventoryTable();
    if (currentSectionId === 'manage-categories') renderCategoriesTable();
    if (currentSectionId === 'equipment-inputs') populateEquipmentSelects('input-eq-select', false);
    if (currentSectionId === 'equipment-outputs') populateEquipmentSelects('output-eq-select', true);
    if (currentSectionId === 'disposal-equipment') {
        populateEquipmentSelects('disposal-eq-select', false);
        renderDisposalsTable();
    }
    if (currentSectionId === 'reports') renderReports();
}

function getStatusBadge(status) {
    if (status === 'Disponible') return 'badge-stock';
    if (status === 'Asignado') return 'badge-assigned';
    if (status === 'En Reparación') return 'badge-repair';
    if (status === 'Dañado') return 'badge-damaged';
    return 'badge-disposal';
}

function populateCategorySelects() {
    const select = document.getElementById('eq-category');
    if (!select) return;

    if (categoriesCache.length === 0) {
        select.innerHTML = `<option value="">-- Crea una categoría en HU07 primero --</option>`;
        return;
    }

    select.innerHTML = categoriesCache.map(c => `<option value="${c.name}">${c.name}</option>`).join('');
}

async function saveEquipment(e) {
    e.preventDefault();
    const code = document.getElementById('eq-code').value.toUpperCase().trim();
    const brand = document.getElementById('eq-brand').value.trim();
    const model = document.getElementById('eq-model').value.trim();
    const category = document.getElementById('eq-category').value;
    const stock = parseInt(document.getElementById('eq-stock').value, 10);
    const status = document.getElementById('eq-status').value;

    if (!category) {
        alert('Primero registra al menos una categoría en HU07.');
        return;
    }

    if (inventoryCache.some(i => i.code === code)) {
        alert(`Error: Ya existe un equipo registrado con el código ${code}.`);
        return;
    }

    try {
        await addDoc(collection(db, "equipment"), {
            code,
            brand,
            model,
            category,
            stock,
            status
        });
        alert('Equipo tecnológico guardado.');
        document.getElementById('form-equipment').reset();
        showSection('query-inventory', 'HU03 - Consultar Inventario Disponible', document.getElementById('nav-query'));
    } catch (err) {
        console.error(err);
        alert('Error al guardar el equipo en Firestore.');
    }
}

function renderUpdateStatusTable() {
    const items = inventoryCache.filter(i => i.status !== 'Dado de Baja');
    const tbody = document.getElementById('table-update-status');

    if (items.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:#64748b;">No hay equipos activos en la base de datos.</td></tr>`;
        return;
    }

    tbody.innerHTML = items.map(i => `
        <tr>
            <td><b>${i.code}</b></td>
            <td>${i.brand} ${i.model}</td>
            <td>${i.category}</td>
            <td>${i.stock} uds</td>
            <td><span class="badge ${getStatusBadge(i.status)}">${i.status}</span></td>
            <td><input type="number" id="qty-${i.id}" class="input-inline-qty" min="1" max="${i.stock}" value="1"></td>
            <td>
                <button type="button" class="btn-action btn-close-ticket" data-id="${i.id}" data-status="Disponible">Disponible</button>
                <button type="button" class="btn-action btn-assign" data-id="${i.id}" data-status="Asignado">Asignado</button>
                <button type="button" class="btn-action btn-warning" data-id="${i.id}" data-status="En Reparación">Reparación</button>
                <button type="button" class="btn-action btn-danger" data-id="${i.id}" data-status="Dañado">Dañado</button>
            </td>
        </tr>
    `).join('');
}

async function changeItemStatus(itemId, newStatus) {
    const source = inventoryCache.find(i => i.id === itemId);
    if (!source) return;

    const qty = parseInt(document.getElementById(`qty-${itemId}`).value, 10);
    if (isNaN(qty) || qty <= 0 || qty > source.stock) {
        alert(`Ingresa una cantidad válida entre 1 y ${source.stock}.`);
        return;
    }
    if (source.status === newStatus) {
        alert(`El equipo ya se encuentra en estado: ${newStatus}.`);
        return;
    }

    try {
        const remainingStock = source.stock - qty;
        const existingTarget = inventoryCache.find(i => i.code === source.code && i.status === newStatus);

        if (existingTarget) {
            await updateDoc(doc(db, "equipment", existingTarget.id), {
                stock: existingTarget.stock + qty
            });
        } else {
            await addDoc(collection(db, "equipment"), {
                code: source.code,
                brand: source.brand,
                model: source.model,
                category: source.category,
                stock: qty,
                status: newStatus
            });
        }

        if (remainingStock === 0) {
            await deleteDoc(doc(db, "equipment", source.id));
        } else {
            await updateDoc(doc(db, "equipment", source.id), {
                stock: remainingStock
            });
        }

        alert(`Estado actualizado: ${qty} unidad(es) en [${newStatus}].`);
    } catch (err) {
        console.error(err);
        alert('Error al actualizar el estado en Firestore.');
    }
}

function renderInventoryTable() {
    const queryText = (document.getElementById('search-input')?.value || '').toLowerCase().trim();
    const statusFilter = document.getElementById('search-status')?.value || 'TODOS';
    const tbody = document.getElementById('table-inventory');

    const filtered = inventoryCache.filter(i => {
        const matchesText = (i.code || '').toLowerCase().includes(queryText) ||
                            (i.brand || '').toLowerCase().includes(queryText) ||
                            (i.model || '').toLowerCase().includes(queryText) ||
                            (i.category || '').toLowerCase().includes(queryText);
        const matchesStatus = statusFilter === 'TODOS' || i.status === statusFilter;
        return matchesText && matchesStatus;
    });

    if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:#64748b;">Inventario vacío o sin coincidencias.</td></tr>`;
        return;
    }

    tbody.innerHTML = filtered.map(i => `
        <tr>
            <td><b>${i.code}</b></td>
            <td>${i.brand}</td>
            <td>${i.model}</td>
            <td>${i.category}</td>
            <td><b>${i.stock}</b> uds</td>
            <td><span class="badge ${getStatusBadge(i.status)}">${i.status}</span></td>
        </tr>
    `).join('');
}

function populateEquipmentSelects(selectId, onlyAvailable) {
    let items = inventoryCache.filter(i => i.status !== 'Dado de Baja');
    if (onlyAvailable) {
        items = items.filter(i => i.status === 'Disponible' && i.stock > 0);
    }

    const selectEl = document.getElementById(selectId);
    if (!selectEl) return;

    if (items.length === 0) {
        selectEl.innerHTML = `<option value="">-- No hay equipos disponibles registrados --</option>`;
        return;
    }

    selectEl.innerHTML = items.map(i =>
        `<option value="${i.id}">[${i.code}] ${i.brand} ${i.model} - ${i.status} (${i.stock} uds)</option>`
    ).join('');
}

async function registerEquipmentInput(e) {
    e.preventDefault();
    const itemId = document.getElementById('input-eq-select').value;
    if (!itemId) { alert('Selecciona un equipo válido.'); return; }

    const source = inventoryCache.find(i => i.id === itemId);
    if (!source) return;

    const provider = document.getElementById('input-provider').value.trim();
    const date = document.getElementById('input-date').value;
    const qty = parseInt(document.getElementById('input-eq-qty').value, 10);

    try {
        await updateDoc(doc(db, "equipment", source.id), {
            stock: source.stock + qty
        });

        await addDoc(collection(db, "movements"), {
            date,
            type: 'Entrada',
            code: source.code,
            equipment: `${source.brand} ${source.model}`,
            qty,
            detail: `Proveedor: ${provider}`,
            createdAt: Date.now()
        });

        alert(`Ingreso registrado: +${qty} unidades en Firestore.`);
        document.getElementById('form-input-stock').reset();
        showSection('query-inventory', 'HU03 - Consultar Inventario Disponible', document.getElementById('nav-query'));
    } catch (err) {
        console.error(err);
        alert('Error al registrar el ingreso.');
    }
}

async function registerEquipmentOutput(e) {
    e.preventDefault();
    const itemId = document.getElementById('output-eq-select').value;
    if (!itemId) { alert('No hay equipos disponibles para entregar.'); return; }

    const source = inventoryCache.find(i => i.id === itemId);
    if (!source) return;

    const responsible = document.getElementById('output-responsible').value.trim();
    const date = document.getElementById('output-date').value;
    const qty = parseInt(document.getElementById('output-eq-qty').value, 10);

    if (qty > source.stock) {
        alert(`Stock insuficiente. Solo hay ${source.stock} unidades disponibles.`);
        return;
    }

    try {
        const remainingStock = source.stock - qty;
        const assignedLot = inventoryCache.find(i => i.code === source.code && i.status === 'Asignado');

        if (assignedLot) {
            await updateDoc(doc(db, "equipment", assignedLot.id), {
                stock: assignedLot.stock + qty
            });
        } else {
            await addDoc(collection(db, "equipment"), {
                code: source.code,
                brand: source.brand,
                model: source.model,
                category: source.category,
                stock: qty,
                status: 'Asignado'
            });
        }

        if (remainingStock === 0) {
            await deleteDoc(doc(db, "equipment", source.id));
        } else {
            await updateDoc(doc(db, "equipment", source.id), {
                stock: remainingStock
            });
        }

        await addDoc(collection(db, "movements"), {
            date,
            type: 'Salida',
            code: source.code,
            equipment: `${source.brand} ${source.model}`,
            qty,
            detail: `Responsable: ${responsible}`,
            createdAt: Date.now()
        });

        alert(`Salida registrada: ${qty} unidad(es) entregadas a ${responsible}.`);
        document.getElementById('form-output-stock').reset();
        showSection('query-inventory', 'HU03 - Consultar Inventario Disponible', document.getElementById('nav-query'));
    } catch (err) {
        console.error(err);
        alert('Error al registrar la salida.');
    }
}

async function saveCategory(e) {
    e.preventDefault();
    const catName = document.getElementById('cat-name').value.trim();
    if (!catName) return;

    if (categoriesCache.some(c => c.name.toLowerCase() === catName.toLowerCase())) {
        alert('Error: Esa categoría ya existe.');
        return;
    }

    try {
        await addDoc(collection(db, "categories"), { name: catName });
        alert('Categoría guardada en Firebase.');
        document.getElementById('form-category').reset();
    } catch (err) {
        console.error(err);
        alert('Error al guardar la categoría.');
    }
}

async function editCategory(catId, oldName) {
    const newName = prompt('Editar nombre de la categoría:', oldName);
    if (!newName || newName.trim() === '' || newName.trim() === oldName) return;

    const cleanName = newName.trim();
    if (categoriesCache.some(c => c.name.toLowerCase() === cleanName.toLowerCase())) {
        alert('Error: Ya existe una categoría con ese nombre.');
        return;
    }

    try {
        await updateDoc(doc(db, "categories", catId), { name: cleanName });

        const matchingItems = inventoryCache.filter(i => i.category === oldName);
        for (const item of matchingItems) {
            await updateDoc(doc(db, "equipment", item.id), { category: cleanName });
        }
        alert('Categoría actualizada.');
    } catch (err) {
        console.error(err);
        alert('Error al editar la categoría.');
    }
}

function renderCategoriesTable() {
    const tbody = document.getElementById('table-categories');
    if (categoriesCache.length === 0) {
        tbody.innerHTML = `<tr><td colspan="3" style="text-align:center; color:#64748b;">No hay categorías creadas todavía.</td></tr>`;
        return;
    }

    tbody.innerHTML = categoriesCache.map(cat => {
        const totalUnits = inventoryCache
            .filter(i => i.category === cat.name && i.status !== 'Dado de Baja')
            .reduce((sum, i) => sum + i.stock, 0);

        return `
            <tr>
                <td><b>${cat.name}</b></td>
                <td>${totalUnits} unidades activas</td>
                <td>
                    <button type="button" class="btn-action btn-assign" data-cat-id="${cat.id}" data-cat-name="${cat.name.replace(/"/g, '&quot;')}">Editar</button>
                </td>
            </tr>
        `;
    }).join('');
}

async function registerEquipmentDisposal(e) {
    e.preventDefault();
    const itemId = document.getElementById('disposal-eq-select').value;
    if (!itemId) { alert('Selecciona un equipo válido.'); return; }

    const source = inventoryCache.find(i => i.id === itemId);
    if (!source) return;

    const date = document.getElementById('disposal-date').value;
    const qty = parseInt(document.getElementById('disposal-qty').value, 10);
    const reason = document.getElementById('disposal-reason').value.trim();

    if (qty > source.stock) {
        alert(`No puedes dar de baja ${qty} unidades. El lote solo tiene ${source.stock}.`);
        return;
    }

    try {
        const remainingStock = source.stock - qty;
        const disposalLot = inventoryCache.find(i => i.code === source.code && i.status === 'Dado de Baja');

        if (disposalLot) {
            await updateDoc(doc(db, "equipment", disposalLot.id), {
                stock: disposalLot.stock + qty
            });
        } else {
            await addDoc(collection(db, "equipment"), {
                code: source.code,
                brand: source.brand,
                model: source.model,
                category: source.category,
                stock: qty,
                status: 'Dado de Baja'
            });
        }

        if (remainingStock === 0) {
            await deleteDoc(doc(db, "equipment", source.id));
        } else {
            await updateDoc(doc(db, "equipment", source.id), {
                stock: remainingStock
            });
        }

        await addDoc(collection(db, "movements"), {
            date,
            type: 'Baja',
            code: source.code,
            equipment: `${source.brand} ${source.model}`,
            qty,
            detail: `Motivo: ${reason}`,
            createdAt: Date.now()
        });

        alert('Baja definitiva registrada en Firebase.');
        document.getElementById('form-disposal').reset();
        document.getElementById('disposal-date').value = new Date().toISOString().split('T')[0];
    } catch (err) {
        console.error(err);
        alert('Error al registrar la baja.');
    }
}

function renderDisposalsTable() {
    const disposals = movementsCache.filter(m => m.type === 'Baja');
    const tbody = document.getElementById('table-disposals');

    if (disposals.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; color:#64748b;">No existen registros de baja definitiva.</td></tr>`;
        return;
    }

    tbody.innerHTML = disposals.map(m => `
        <tr>
            <td>${m.date}</td>
            <td><b>${m.code}</b></td>
            <td>${m.equipment}</td>
            <td>${m.qty} uds</td>
            <td>${m.detail.replace('Motivo: ', '')}</td>
        </tr>
    `).join('');
}

function renderReports() {
    const avail = inventoryCache.filter(i => i.status === 'Disponible').reduce((a, b) => a + b.stock, 0);
    const assigned = inventoryCache.filter(i => i.status === 'Asignado').reduce((a, b) => a + b.stock, 0);
    const repair = inventoryCache.filter(i => i.status === 'En Reparación' || i.status === 'Dañado').reduce((a, b) => a + b.stock, 0);
    const disposed = inventoryCache.filter(i => i.status === 'Dado de Baja').reduce((a, b) => a + b.stock, 0);
    const entries = movementsCache.filter(m => m.type === 'Entrada').reduce((a, b) => a + b.qty, 0);
    const exits = movementsCache.filter(m => m.type === 'Salida').reduce((a, b) => a + b.qty, 0);

    document.getElementById('table-report-summary').innerHTML = `
        <tr><td><b>Equipos Disponibles en Almacén</b></td><td style="color:#16a34a; font-weight:bold;">${avail} unidades</td></tr>
        <tr><td><b>Equipos Asignados / Prestados</b></td><td style="color:#2563eb; font-weight:bold;">${assigned} unidades</td></tr>
        <tr><td><b>Equipos en Reparación o Dañados</b></td><td style="color:#ea580c; font-weight:bold;">${repair} unidades</td></tr>
        <tr><td><b>Equipos Dados de Baja</b></td><td style="color:#dc2626; font-weight:bold;">${disposed} unidades</td></tr>
        <tr><td><b>Total Unidades Ingresadas (Entradas)</b></td><td>${entries} unidades</td></tr>
        <tr><td><b>Total Unidades Entregadas (Salidas)</b></td><td>${exits} unidades</td></tr>
    `;

    const movBody = document.getElementById('table-report-movements');
    if (movementsCache.length === 0) {
        movBody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:#64748b;">Aún no se han registrado entradas, salidas ni bajas.</td></tr>`;
    } else {
        movBody.innerHTML = movementsCache.map(m => {
            const badge = m.type === 'Entrada' ? 'badge-stock' : (m.type === 'Salida' ? 'badge-assigned' : 'badge-damaged');
            return `
                <tr>
                    <td>${m.date}</td>
                    <td><span class="badge ${badge}">${m.type}</span></td>
                    <td><b>${m.code}</b></td>
                    <td>${m.equipment}</td>
                    <td>${m.qty} uds</td>
                    <td>${m.detail}</td>
                </tr>
            `;
        }).join('');
    }
}

function exportReportExcel() {
    let csv = '\uFEFFINVENTARIO ACTUAL\nCodigo;Marca;Modelo;Categoria;Stock;Estado\n';
    inventoryCache.forEach(i => {
        csv += `${i.code};${i.brand};${i.model};${i.category};${i.stock};${i.status}\n`;
    });

    csv += '\nHISTORIAL DE MOVIMIENTOS\nFecha;Tipo;Codigo;Equipo;Cantidad;Detalle\n';
    movementsCache.forEach(m => {
        csv += `${m.date};${m.type};${m.code};${m.equipment};${m.qty};${m.detail}\n`;
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `Reporte_Almacen_${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
}

function updateDashboardStats() {
    document.getElementById('stat-total-inv').textContent = inventoryCache
        .filter(i => i.status !== 'Dado de Baja')
        .reduce((a, b) => a + b.stock, 0);

    document.getElementById('stat-avail-inv').textContent = inventoryCache
        .filter(i => i.status === 'Disponible')
        .reduce((a, b) => a + b.stock, 0);

    document.getElementById('stat-assigned-inv').textContent = inventoryCache
        .filter(i => i.status === 'Asignado')
        .reduce((a, b) => a + b.stock, 0);

    document.getElementById('stat-repair-inv').textContent = inventoryCache
        .filter(i => i.status === 'En Reparación' || i.status === 'Dañado')
        .reduce((a, b) => a + b.stock, 0);
}
