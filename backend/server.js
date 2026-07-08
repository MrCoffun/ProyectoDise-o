const session = require('express-session');
const bcrypt = require('bcryptjs');
const express = require('express');
const cors = require('cors');
const Database = require('better-sqlite3');
const path = require('path');
const app = express();
const PORT = 3000;

// Conexión a la base de datos
const db = new Database(path.join(__dirname, 'database.db'));

// Middleware
app.use(cors());
app.use(express.json());

app.use(session({
  secret: 'clave_secreta_clinica',
  resave: false,
  saveUninitialized: false
}));

// Servir frontend
/*app.use(express.static(path.join(__dirname, '../frontend')));*/

app.get('/', requiereLogin, requiereRol('recepcionista'), (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

app.get('/medico', requiereLogin, requiereRol('medico'), (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/medico.html'));
});

app.get('/admin', requiereLogin, requiereRol('admin'), (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/admin.html'));
});

app.get('/styles.css', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/styles.css'));
});

//API: BUSCAR PACIENTE POR DNI MEDICO
app.get('/buscar-pacientes', requiereLogin, requiereRol('medico'), (req, res) => {
  const { q } = req.query;

  if (!q) {
    return res.json([]);
  }

  const pacientes = db.prepare(`
    SELECT id, nombre, apellido, dni
    FROM pacientes
    WHERE nombre LIKE ?
       OR apellido LIKE ?
       OR dni LIKE ?
    ORDER BY apellido, nombre
    LIMIT 10
  `).all(`%${q}%`, `%${q}%`, `%${q}%`);

  res.json(pacientes);
});

//API: MOSTRAR HISTORIAL CLINICO A MEDICO POR BUSQUEDA DE PACIENTE
app.get('/historial-paciente/:id', requiereLogin, requiereRol('medico'), (req, res) => {
  const historial = db.prepare(`
    SELECT
      citas.fecha,
      citas.hora,
      citas.especialidad,
      citas.estado,
      citas.observaciones,
      medicos.nombre AS medico_nombre,
      medicos.apellido AS medico_apellido
    FROM citas
    INNER JOIN medicos ON medicos.id = citas.medico_id
    WHERE citas.paciente_id = ?
    ORDER BY citas.fecha DESC, citas.hora DESC
  `).all(req.params.id);

  res.json(historial);
});

//LOGIN
function requiereLogin(req, res, next) {
  if (!req.session.usuario) {
    return res.redirect('/login');
  }
  next();
}

function requiereRol(rol) {
  return (req, res, next) => {
    if (!req.session.usuario || req.session.usuario.rol !== rol) {
      return res.status(403).json({ error: 'No autorizado' });
    }
    next();
  };
}

// API: recibir info medico
app.get('/perfil-medico', requiereLogin, requiereRol('medico'), (req, res) => {
  const usuarioId = req.session.usuario.id;

  const medico = db.prepare(`
    SELECT 
      nombre,
      apellido,
      dni,
      codigo_medico,
      edad,
      especialidad,
      telefono,
      correo
    FROM medicos
    WHERE usuario_id = ?
  `).get(usuarioId);

  if (!medico) {
    return res.status(404).json({ error: 'Perfil médico no encontrado' });
  }

  res.json(medico);
});

// API: Perfil
app.get('/mi-perfil', requiereLogin, (req, res) => {
  const usuarioId = req.session.usuario.id;

  const usuario = db.prepare(`
    SELECT id, nombre, usuario, rol
    FROM usuarios
    WHERE id = ?
  `).get(usuarioId);

  if (!usuario) {
    return res.status(404).json({ error: 'Usuario no encontrado' });
  }

  if (usuario.rol === 'medico') {
    const medico = db.prepare(`
      SELECT
        medicos.nombre,
        medicos.apellido,
        medicos.dni,
        medicos.codigo_medico,
        medicos.edad,
        medicos.especialidad,
        medicos.telefono,
        medicos.correo,
        usuarios.usuario,
        usuarios.rol
      FROM medicos
      INNER JOIN usuarios ON usuarios.id = medicos.usuario_id
      WHERE medicos.usuario_id = ?
    `).get(usuarioId);

    return res.json(medico || usuario);
  }

  res.json(usuario);
});

//API: especialidades
app.get('/especialidades', requiereLogin, requiereRol('recepcionista'), (req, res) => {
  const especialidades = db.prepare(`
    SELECT DISTINCT especialidad
    FROM medicos
    ORDER BY especialidad
  `).all();

  res.json(especialidades);
});

// API: listar médicos por especialidad
app.get('/medicos-por-especialidad/:especialidad', requiereLogin, requiereRol('recepcionista'), (req, res) => {
  const medicos = db.prepare(`
      SELECT medicos.id, medicos.nombre, medicos.apellido, medicos.especialidad
      FROM medicos
      INNER JOIN usuarios ON usuarios.id = medicos.usuario_id
      WHERE medicos.especialidad = ?
      AND usuarios.activo = 1
      ORDER BY medicos.apellido, medicos.nombre
  `).all(req.params.especialidad);

  res.json(medicos);
});

// API: listar medicos para recepcion
app.get('/medicos', requiereLogin, requiereRol('recepcionista'), (req, res) => {
  const medicos = db.prepare(`
    SELECT id, nombre, apellido, especialidad
    FROM medicos
    ORDER BY apellido, nombre
  `).all();

  res.json(medicos);
});

// API: listar médicos para admin
app.get('/admin/medicos', requiereLogin, requiereRol('admin'), (req, res) => {
  const medicos = db.prepare(`
    SELECT id, nombre, apellido, especialidad, codigo_medico
    FROM medicos
    ORDER BY apellido, nombre
  `).all();

  res.json(medicos);
});

// API: listar citas para recepcion con filtros
app.get('/citas', requiereLogin, requiereRol('recepcionista'), (req, res) => {
  const { fecha, medico_id, especialidad, estado } = req.query;

  let sql = `
    SELECT
      citas.id,
      citas.fecha,
      citas.hora,
      citas.especialidad,
      citas.estado,
      pacientes.nombre AS paciente_nombre,
      pacientes.apellido AS paciente_apellido,
      medicos.nombre AS medico_nombre,
      medicos.apellido AS medico_apellido
    FROM citas
    INNER JOIN pacientes ON pacientes.id = citas.paciente_id
    INNER JOIN medicos ON medicos.id = citas.medico_id
    WHERE 1 = 1
  `;

  const params = [];

  if (fecha) {
    sql += ' AND citas.fecha = ?';
    params.push(fecha);
  }

  if (medico_id) {
    sql += ' AND citas.medico_id = ?';
    params.push(medico_id);
  }

  if (especialidad) {
    sql += ' AND citas.especialidad = ?';
    params.push(especialidad);
  }

  if (estado) {
    sql += ' AND citas.estado = ?';
    params.push(estado);
  }

  sql += ' ORDER BY citas.fecha, citas.hora';

  const citas = db.prepare(sql).all(...params);

  res.json(citas);
});

// API: cancelar cita desde recepcion
app.put('/citas/:id/cancelar', requiereLogin, requiereRol('recepcionista'), (req, res) => {
  const result = db.prepare(`
    UPDATE citas
    SET estado = 'cancelada'
    WHERE id = ? AND estado = 'pendiente'
  `).run(req.params.id);

  if (result.changes === 0) {
    return res.status(400).json({ error: 'La cita no existe o ya no está pendiente' });
  }

  res.json({ mensaje: 'Cita cancelada correctamente' });
});

//API: horarios disponibles por médico
app.get('/horarios-disponibles', requiereLogin, requiereRol('recepcionista'), (req, res) => {
  const { medico_id, fecha } = req.query;

  if (!medico_id || !fecha) {
    return res.status(400).json({ error: 'Médico y fecha son obligatorios' });
  }

  const ahora = new Date();
  const hoy = ahora.toISOString().slice(0, 10);
  const horaActual = ahora.toTimeString().slice(0, 5);

  if (fecha < hoy) {
    return res.json([]);
  }

  const dias = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
  const diaSemana = dias[new Date(fecha + 'T00:00:00').getDay()];

  const horarios = db.prepare(`
    SELECT hora_inicio, hora_fin, duracion_cita
    FROM horarios_medico
    WHERE medico_id = ? AND dia_semana = ?
  `).all(medico_id, diaSemana);

  const citasTomadas = db.prepare(`
    SELECT hora
    FROM citas
    WHERE medico_id = ?
      AND fecha = ?
      AND estado = 'pendiente'
  `).all(medico_id, fecha).map(c => c.hora);

  const disponibles = [];

  horarios.forEach(h => {
    let [hora, minuto] = h.hora_inicio.split(':').map(Number);
    const [finHora, finMinuto] = h.hora_fin.split(':').map(Number);

    while (hora < finHora || (hora === finHora && minuto < finMinuto)) {
      const horaTexto = `${String(hora).padStart(2, '0')}:${String(minuto).padStart(2, '0')}`;

      const horarioYaPaso = fecha === hoy && horaTexto <= horaActual;
      const horarioOcupado = citasTomadas.includes(horaTexto);

      if (!horarioYaPaso && !horarioOcupado) {
        disponibles.push(horaTexto);
      }

      minuto += h.duracion_cita;

      if (minuto >= 60) {
        hora += Math.floor(minuto / 60);
        minuto = minuto % 60;
      }
    }
  });

  res.json(disponibles);
});

//API: guardar cita
app.post('/citas', requiereLogin, requiereRol('recepcionista'), (req, res) => {
  const { paciente_id, medico_id, especialidad, fecha, hora } = req.body;

  const citaExistente = db.prepare(`
    SELECT id
    FROM citas
    WHERE medico_id = ? AND fecha = ? AND hora = ?
  `).get(medico_id, fecha, hora);

  if (citaExistente) {
    return res.status(400).json({ error: 'Ese horario ya está ocupado' });
  }

  db.prepare(`
    INSERT INTO citas (paciente_id, medico_id, especialidad, fecha, hora, estado)
    VALUES (?, ?, ?, ?, ?, 'pendiente')
  `).run(paciente_id, medico_id, especialidad, fecha, hora);

  res.json({ mensaje: 'Cita agendada correctamente' });
});

// API: listar pacientes
app.get('/pacientes', requiereLogin, requiereRol('recepcionista'), (req, res) => {
  const pacientes = db.prepare('SELECT * FROM pacientes').all();
  res.json(pacientes);
});

// API: agregar paciente
app.post('/pacientes', requiereLogin, requiereRol('recepcionista'), (req, res) => {
  const { nombre, apellido, dni, telefono } = req.body;
  const fecha = new Date().toISOString().slice(0, 19).replace('T', ' ');
  db.prepare('INSERT INTO pacientes (nombre, apellido, dni, telefono, fecha_registro) VALUES (?, ?, ?, ?, ?)')
    .run(nombre, apellido, dni, telefono, fecha);
  res.json({ mensaje: 'Paciente agregado correctamente' });
});


// API: editar paciente
app.put('/pacientes/:id', requiereLogin, requiereRol('recepcionista'), (req, res) => {
  console.log("PUT recibido:", req.params.id, req.body); // Verifica en consola

  const { nombre, apellido, dni, telefono } = req.body;
  const stmt = db.prepare(`
    UPDATE pacientes
    SET nombre = ?, apellido = ?, dni = ?, telefono = ?
    WHERE id = ?
  `);
  const result = stmt.run(nombre, apellido, dni, telefono, req.params.id);

  if (result.changes > 0) {
    res.json({ message: 'Paciente actualizado' });
  } else {
    res.status(404).json({ error: 'Paciente no encontrado' });
  }
});


//API: eliminar paciente
app.delete('/pacientes/:id', requiereLogin, requiereRol('recepcionista'), (req, res) => {
  console.log("DELETE recibido:", req.params.id); // debug

  const stmt = db.prepare(`DELETE FROM pacientes WHERE id = ?`);
  const result = stmt.run(req.params.id);

  if (result.changes > 0) {
    res.json({ message: 'Paciente eliminado' });
  } else {
    res.status(404).json({ error: 'Paciente no encontrado' });
  }
});

//API: login
app.get('/login', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/login.html'));
});

app.post('/login', (req, res) => {
  const { usuario, password } = req.body;

  const user = db.prepare('SELECT * FROM usuarios WHERE usuario = ?').get(usuario);

  if (!user) {
    return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
  }

  if (user.activo === 0) {
  return res.status(403).json({ error: 'Usuario desactivado. Contacte al administrador.' });
}

  const passwordCorrecta = bcrypt.compareSync(password, user.password_hash);

  if (!passwordCorrecta) {
    return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });
  }

  req.session.usuario = {
    id: user.id,
    nombre: user.nombre,
    rol: user.rol
  };

  if (user.rol === 'recepcionista') {
    return res.json({ redirect: '/' });
  }

  if (user.rol === 'medico') {
  return res.json({ redirect: '/medico' });
  }

  if (user.rol === 'admin') {
  return res.json({ redirect: '/admin' });
}

});

//API: logout
app.get('/logout', (req, res) => {
  req.session.destroy(() => {
    res.redirect('/login');
  });
});



app.get('/mis-citas', requiereLogin, requiereRol('medico'), (req, res) => {
  const usuarioId = req.session.usuario.id;

  const citas = db.prepare(`
    SELECT 
      citas.id,
      citas.fecha,
      citas.hora,
      citas.especialidad,
      citas.estado,
      pacientes.nombre,
      pacientes.apellido
    FROM citas
    INNER JOIN pacientes ON pacientes.id = citas.paciente_id
    INNER JOIN medicos ON medicos.id = citas.medico_id
    WHERE medicos.usuario_id = ?
      AND citas.estado = 'pendiente'
    ORDER BY citas.fecha, citas.hora
  `).all(usuarioId);

  res.json(citas);
});

app.put('/citas/:id/estado', requiereLogin, requiereRol('medico'), (req, res) => {
  const usuarioId = req.session.usuario.id;
  const { estado, observaciones } = req.body;

  const estadosPermitidos = ['atendida', 'no_asistio'];

  if (!estadosPermitidos.includes(estado)) {
    return res.status(400).json({ error: 'Estado no permitido' });
  }

  const cita = db.prepare(`
    SELECT citas.id
    FROM citas
    INNER JOIN medicos ON medicos.id = citas.medico_id
    WHERE citas.id = ? AND medicos.usuario_id = ?
  `).get(req.params.id, usuarioId);

  if (!cita) {
    return res.status(404).json({ error: 'Cita no encontrada' });
  }

  if (estado === 'atendida') {
  db.prepare(`
    UPDATE citas
    SET estado = ?, observaciones = ?
    WHERE id = ?
  `).run(estado, observaciones || '', req.params.id);
} else {
  db.prepare(`
    UPDATE citas
    SET estado = ?
    WHERE id = ?
  `).run(estado, req.params.id);
}

  res.json({ mensaje: 'Estado de cita actualizado correctamente' });
});

app.get('/mis-horarios', requiereLogin, requiereRol('medico'), (req, res) => {
  const usuarioId = req.session.usuario.id;

  const horarios = db.prepare(`
    SELECT
      horarios_medico.dia_semana,
      horarios_medico.hora_inicio,
      horarios_medico.hora_fin,
      horarios_medico.duracion_cita
    FROM horarios_medico
    INNER JOIN medicos ON medicos.id = horarios_medico.medico_id
    WHERE medicos.usuario_id = ?
    ORDER BY horarios_medico.dia_semana, horarios_medico.hora_inicio
  `).all(usuarioId);

  res.json(horarios);
});

// API: crear usuarios desde admin
app.post('/admin/usuarios', requiereLogin, requiereRol('admin'), (req, res) => {
  const {
    nombre,
    apellido,
    usuario,
    password,
    rol,
    dni,
    codigo_medico,
    edad,
    especialidad,
    telefono,
    correo
  } = req.body;

  const rolesPermitidos = ['recepcionista', 'medico'];

  if (!rolesPermitidos.includes(rol)) {
    return res.status(400).json({ error: 'Rol no permitido' });
  }

  if (!nombre || !usuario || !password || !rol) {
    return res.status(400).json({ error: 'Nombre, usuario, contraseña y rol son obligatorios' });
  }

  if (rol === 'medico') {
    if (!apellido || !dni || !codigo_medico || !especialidad) {
      return res.status(400).json({ error: 'Apellido, DNI, código médico y especialidad son obligatorios para médicos' });
    }
  }

  const existeUsuario = db.prepare(`
    SELECT id
    FROM usuarios
    WHERE usuario = ?
  `).get(usuario);

  if (existeUsuario) {
    return res.status(400).json({ error: 'El usuario ya existe' });
  }

  const passwordHash = bcrypt.hashSync(password, 10);

  const result = db.prepare(`
    INSERT INTO usuarios (nombre, usuario, password_hash, rol)
    VALUES (?, ?, ?, ?)
  `).run(nombre, usuario, passwordHash, rol);

  const usuarioId = result.lastInsertRowid;

  if (rol === 'medico') {
    db.prepare(`
      INSERT INTO medicos (
        usuario_id,
        nombre,
        apellido,
        dni,
        codigo_medico,
        edad,
        especialidad,
        telefono,
        correo
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      usuarioId,
      nombre,
      apellido,
      dni,
      codigo_medico,
      edad || null,
      especialidad,
      telefono || '',
      correo || ''
    );
  }

  res.json({ mensaje: 'Usuario creado correctamente' });
});

// API: listar usuarios desde admin
app.get('/admin/usuarios', requiereLogin, requiereRol('admin'), (req, res) => {
  const usuarios = db.prepare(`
    SELECT
      usuarios.id,
      usuarios.nombre,
      usuarios.usuario,
      usuarios.rol,
      usuarios.activo,
      medicos.apellido,
      medicos.especialidad,
      medicos.codigo_medico
    FROM usuarios
    LEFT JOIN medicos ON medicos.usuario_id = usuarios.id
    ORDER BY usuarios.rol, usuarios.nombre
  `).all();

  res.json(usuarios);
});

// API: crear horario médico desde admin
app.post('/admin/horarios-medico', requiereLogin, requiereRol('admin'), (req, res) => {
  const {
    medico_id,
    dia_semana,
    hora_inicio,
    hora_fin,
    duracion_cita
  } = req.body;

  if (!medico_id || !dia_semana || !hora_inicio || !hora_fin || !duracion_cita) {
    return res.status(400).json({ error: 'Todos los campos son obligatorios' });
  }

  db.prepare(`
    INSERT INTO horarios_medico (
      medico_id,
      dia_semana,
      hora_inicio,
      hora_fin,
      duracion_cita
    )
    VALUES (?, ?, ?, ?, ?)
  `).run(
    medico_id,
    dia_semana,
    hora_inicio,
    hora_fin,
    duracion_cita
  );

  res.json({ mensaje: 'Horario creado correctamente' });
});

// API: listar horarios médicos desde admin
app.get('/admin/horarios-medico', requiereLogin, requiereRol('admin'), (req, res) => {
  const horarios = db.prepare(`
    SELECT
      horarios_medico.id,
      horarios_medico.medico_id,
      horarios_medico.dia_semana,
      horarios_medico.hora_inicio,
      horarios_medico.hora_fin,
      horarios_medico.duracion_cita,
      medicos.nombre,
      medicos.apellido,
      medicos.especialidad
    FROM horarios_medico
    INNER JOIN medicos ON medicos.id = horarios_medico.medico_id
    ORDER BY medicos.apellido, horarios_medico.dia_semana, horarios_medico.hora_inicio
  `).all();

  res.json(horarios);
});

// API: actualizar horario médico desde admin
app.put('/admin/horarios-medico/:id', requiereLogin, requiereRol('admin'), (req, res) => {
  const {
    medico_id,
    dia_semana,
    hora_inicio,
    hora_fin,
    duracion_cita
  } = req.body;

  if (!medico_id || !dia_semana || !hora_inicio || !hora_fin || !duracion_cita) {
    return res.status(400).json({ error: 'Todos los campos son obligatorios' });
  }

  const result = db.prepare(`
    UPDATE horarios_medico
    SET medico_id = ?, dia_semana = ?, hora_inicio = ?, hora_fin = ?, duracion_cita = ?
    WHERE id = ?
  `).run(
    medico_id,
    dia_semana,
    hora_inicio,
    hora_fin,
    duracion_cita,
    req.params.id
  );

  if (result.changes === 0) {
    return res.status(404).json({ error: 'Horario no encontrado' });
  }

  res.json({ mensaje: 'Horario actualizado correctamente' });
});

// API: eliminar horario médico desde admin
app.delete('/admin/horarios-medico/:id', requiereLogin, requiereRol('admin'), (req, res) => {
  const result = db.prepare(`
    DELETE FROM horarios_medico
    WHERE id = ?
  `).run(req.params.id);

  if (result.changes === 0) {
    return res.status(404).json({ error: 'Horario no encontrado' });
  }

  res.json({ mensaje: 'Horario eliminado correctamente' });
});

// API: activar/desactivar usuario desde admin
app.put('/admin/usuarios/:id/activo', requiereLogin, requiereRol('admin'), (req, res) => {
  const adminId = req.session.usuario.id;
  const usuarioId = Number(req.params.id);
  const { activo } = req.body;

  if (adminId === usuarioId) {
    return res.status(400).json({ error: 'No puedes desactivar tu propio usuario' });
  }

  if (![0, 1].includes(Number(activo))) {
    return res.status(400).json({ error: 'Estado inválido' });
  }

  const result = db.prepare(`
    UPDATE usuarios
    SET activo = ?
    WHERE id = ?
  `).run(Number(activo), usuarioId);

  if (result.changes === 0) {
    return res.status(404).json({ error: 'Usuario no encontrado' });
  }

  res.json({
    mensaje: Number(activo) === 1 ? 'Usuario activado correctamente' : 'Usuario desactivado correctamente'
  });
});

// Iniciar servidor
app.listen(PORT, () => {
  console.log(`Servidor corriendo en http://localhost:${PORT}`);
});


/*

 // REGISTRO NUEVOS USUARIOS Y PERFIL MEDICO - TEMPORAL
app.post('/usuarios', (req, res) => {
  const {
    nombre,
    apellido,
    usuario,
    password,
    rol,
    dni,
    codigo_medico,
    edad,
    especialidad,
    telefono,
    correo
  } = req.body;

  const passwordHash = bcrypt.hashSync(password, 10);

  const result = db.prepare(`
    INSERT INTO usuarios (nombre, usuario, password_hash, rol)
    VALUES (?, ?, ?, ?)
  `).run(nombre, usuario, passwordHash, rol);

  const usuarioId = result.lastInsertRowid;

  if (rol === 'medico') {
    db.prepare(`
      INSERT INTO medicos (
        usuario_id,
        nombre,
        apellido,
        dni,
        codigo_medico,
        edad,
        especialidad,
        telefono,
        correo
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      usuarioId,
      nombre,
      apellido,
      dni,
      codigo_medico,
      edad,
      especialidad,
      telefono,
      correo
    );
  }

  res.json({
    mensaje: 'Usuario creado correctamente',
    usuario_id: usuarioId
  });
});
*/
/*
db.prepare(`
  CREATE TABLE IF NOT EXISTS usuarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nombre TEXT NOT NULL,
    usuario TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    rol TEXT NOT NULL CHECK (rol IN ('recepcionista', 'medico', 'admin'))
  )
`).run();


try {
  db.pragma('foreign_keys = OFF');

  db.prepare(`DROP TABLE IF EXISTS usuarios_nueva`).run();

  db.prepare(`
    CREATE TABLE usuarios_nueva (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      usuario TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      rol TEXT NOT NULL CHECK (rol IN ('recepcionista', 'medico', 'admin'))
    )
  `).run();

  db.prepare(`
    INSERT INTO usuarios_nueva (id, nombre, usuario, password_hash, rol)
    SELECT id, nombre, usuario, password_hash, rol
    FROM usuarios
  `).run();

  db.prepare(`DROP TABLE usuarios`).run();

  db.prepare(`ALTER TABLE usuarios_nueva RENAME TO usuarios`).run();

  db.pragma('foreign_keys = ON');

  console.log('Tabla usuarios migrada correctamente');
} catch (error) {
  db.pragma('foreign_keys = ON');
  console.log('Migración usuarios no aplicada:', error.message);
}
*/

/*
db.prepare(`
  CREATE TABLE IF NOT EXISTS citas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    paciente_id INTEGER NOT NULL,
    medico_id INTEGER NOT NULL,
    especialidad TEXT NOT NULL,
    fecha TEXT NOT NULL,
    hora TEXT NOT NULL,
    estado TEXT DEFAULT 'pendiente',
    FOREIGN KEY (paciente_id) REFERENCES pacientes(id),
    FOREIGN KEY (medico_id) REFERENCES usuarios(id)
  )
`).run();

db.prepare(`
  CREATE TABLE IF NOT EXISTS medicos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario_id INTEGER UNIQUE NOT NULL,
    nombre TEXT NOT NULL,
    apellido TEXT NOT NULL,
    dni TEXT UNIQUE NOT NULL,
    codigo_medico TEXT UNIQUE NOT NULL,
    edad INTEGER,
    especialidad TEXT NOT NULL,
    telefono TEXT,
    correo TEXT,
    FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
  )
`).run();

db.prepare(`
  CREATE TABLE IF NOT EXISTS citas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    paciente_id INTEGER NOT NULL,
    medico_id INTEGER NOT NULL,
    especialidad TEXT NOT NULL,
    fecha TEXT NOT NULL,
    hora TEXT NOT NULL,
    estado TEXT DEFAULT 'pendiente',
    FOREIGN KEY (paciente_id) REFERENCES pacientes(id),
    FOREIGN KEY (medico_id) REFERENCES medicos(id)
  )
`).run();

try {
  db.prepare(`
    ALTER TABLE citas ADD COLUMN observaciones TEXT
  `).run();
} catch (error) {
  // La columna ya existe, no hacemos nada
}
*/

/*
// TEMPORAL: crear horarios de médicos desde Thunder
app.post('/horarios-medico', (req, res) => {
  const {
    medico_id,
    dia_semana,
    hora_inicio,
    hora_fin,
    duracion_cita
  } = req.body;

  db.prepare(`
    INSERT INTO horarios_medico (
      medico_id,
      dia_semana,
      hora_inicio,
      hora_fin,
      duracion_cita
    )
    VALUES (?, ?, ?, ?, ?)
  `).run(
    medico_id,
    dia_semana,
    hora_inicio,
    hora_fin,
    duracion_cita || 30
  );

  res.json({ mensaje: 'Horario médico creado correctamente' });
});

// TEMPORAL: listar médicos para desarrollo
app.get('/medicos', (req, res) => {
  const medicos = db.prepare(`
    SELECT 
      id,
      nombre,
      apellido,
      especialidad,
      codigo_medico
    FROM medicos
    ORDER BY apellido, nombre
  `).all();

  res.json(medicos);
});

*/

try {
  db.prepare(`
    ALTER TABLE usuarios ADD COLUMN activo INTEGER DEFAULT 1
  `).run();
} catch (error) {
  // La columna ya existe
}