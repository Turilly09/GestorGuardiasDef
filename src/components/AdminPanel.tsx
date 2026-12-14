import React, { useState, useEffect, useRef } from 'react';
import { collection, onSnapshot, addDoc, updateDoc, doc, deleteDoc, setDoc, query, orderBy, getDoc } from 'firebase/firestore';
import { GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut, User } from 'firebase/auth';
import { db, auth } from '../lib/firebase';
import { Teacher, TurnConfig, Guardia, Group, EducationLevel } from '../types';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import { UserPlus, Clock, Download, Archive, ArchiveRestore, Edit2, Check, X, AlertTriangle, LogOut, Calendar, Zap, PlusCircle, ClipboardPlus } from 'lucide-react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { getDayOfWeekFromDateStr, getMostRecentDateForWeekday } from '../lib/utils';

const defaultTurns: TurnConfig[] = [
  { period: 1, startTime: '08:00', endTime: '08:55' },
  { period: 2, startTime: '08:55', endTime: '09:50' },
  { period: 3, startTime: '09:50', endTime: '10:45' },
  { period: 4, startTime: '11:15', endTime: '12:10' },
  { period: 5, startTime: '12:10', endTime: '13:05' },
  { period: 6, startTime: '13:05', endTime: '14:00' },
  { period: 7, startTime: '14:00', endTime: '14:55' },
  { period: 8, startTime: '14:55', endTime: '15:50' },
  { period: 9, startTime: '15:50', endTime: '16:45' },
  { period: 10, startTime: '17:15', endTime: '18:10' },
  { period: 11, startTime: '18:10', endTime: '19:05' },
  { period: 12, startTime: '19:05', endTime: '20:00' },
];

export function AdminPanel() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [guardias, setGuardias] = useState<Guardia[]>([]);
  const [newTeacherName, setNewTeacherName] = useState('');
  const [newTeacherEmail, setNewTeacherEmail] = useState('');
  const [teacherError, setTeacherError] = useState('');
  const [editingTeacherId, setEditingTeacherId] = useState<string | null>(null);
  const [editingTeacherName, setEditingTeacherName] = useState('');
  const [turns, setTurns] = useState<TurnConfig[]>(defaultTurns);
  const [groups, setGroups] = useState<Group[]>([]);
  const [confirmDialog, setConfirmDialog] = useState<{ isOpen: boolean, title: string, message: string, onConfirm: () => void } | null>(null);
  const [alertDialog, setAlertDialog] = useState<{ isOpen: boolean, message: string } | null>(null);
  
  const [admins, setAdmins] = useState<{email: string}[]>([]);
  const [newAdminEmail, setNewAdminEmail] = useState('');

  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupLevel, setNewGroupLevel] = useState<EducationLevel>('ESO');

  const [subjectsInput, setSubjectsInput] = useState('');
  const [bulkTeachersInput, setBulkTeachersInput] = useState('');
  const [autoAssignEnabled, setAutoAssignEnabled] = useState<boolean>(false);

  // State for adding uncounted/extra guardias manually
  const extraSectionRef = useRef<HTMLDivElement>(null);
  const [extraTeacherId, setExtraTeacherId] = useState('');
  const [extraPeriod, setExtraPeriod] = useState<number>(1);
  const [extraQuantity, setExtraQuantity] = useState<number>(1);
  const [extraLevel, setExtraLevel] = useState<EducationLevel>('Sin clasificar');
  const [extraDateStr, setExtraDateStr] = useState<string>(format(new Date(), 'yyyy-MM-dd'));
  const [extraAbsentTeacherId, setExtraAbsentTeacherId] = useState<string>('');
  const [extraNotes, setExtraNotes] = useState<string>('');
  const [isSavingExtra, setIsSavingExtra] = useState<boolean>(false);

  useEffect(() => {
    // Only subscribe to collections if authenticated, else we might get permission errors
    let unsubTeachers: () => void = () => {};
    let unsubGuardias: () => void = () => {};
    let unsubConfig: () => void = () => {};
    let unsubAdmins: () => void = () => {};
    let unsubGroups: () => void = () => {};

    if (isAuthenticated) {
      unsubTeachers = onSnapshot(collection(db, 'teachers'), (snap) => {
        setTeachers(snap.docs.map(d => ({ id: d.id, ...d.data() } as Teacher)));
      });

      unsubGroups = onSnapshot(collection(db, 'groups'), (snap) => {
        setGroups(snap.docs.map(d => ({ id: d.id, ...d.data() } as Group)));
      });

      const qGuardias = query(collection(db, 'guardias'));
      unsubGuardias = onSnapshot(qGuardias, (snap) => {
        const docs = snap.docs.map(d => ({ id: d.id, ...d.data() } as Guardia));
        docs.sort((a, b) => {
          if (a.dateStr === b.dateStr) return Number(a.period) - Number(b.period);
          return b.dateStr.localeCompare(a.dateStr);
        });
        setGuardias(docs);
      }, (error) => {
        console.error("Error fetching guardias:", error);
      });

      unsubConfig = onSnapshot(doc(db, 'config', 'general'), (snap) => {
        if (snap.exists()) {
          const data = snap.data();
          if (data.turns) {
            let dbTurns = data.turns;
            if (dbTurns.length < 12) {
              dbTurns = [...dbTurns, ...defaultTurns.slice(dbTurns.length)];
            }
            setTurns(dbTurns);
          }
          if (data.subjects) setSubjectsInput(data.subjects.join(', '));
          if (data.autoAssignEnabled !== undefined) setAutoAssignEnabled(data.autoAssignEnabled);
        } else {
          setDoc(doc(db, 'config', 'general'), { turns: defaultTurns });
        }
      });
      
      unsubAdmins = onSnapshot(collection(db, 'admins'), (snap) => {
        setAdmins(snap.docs.map(d => ({ email: d.id })));
      });
    }

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      if (user) {
        if (user.email === 'cebrian.andres@iesutrillas.es' || user.email === 'capivaraestudio@gmail.com') {
          setIsAuthenticated(true);
          setCurrentUser(user);
        } else {
          // Check if user is in 'admins' collection by email
          const adminDoc = await getDoc(doc(db, 'admins', user.email || 'unknown'));
          if (adminDoc.exists()) {
            setIsAuthenticated(true);
            setCurrentUser(user);
          } else {
            setIsAuthenticated(false);
            setCurrentUser(user);
          }
        }
      } else {
        setIsAuthenticated(false);
        setCurrentUser(null);
      }
      setAuthLoading(false);
    });

    return () => { unsubAuth(); unsubTeachers(); unsubGuardias(); unsubConfig(); unsubAdmins(); unsubGroups(); };
  }, [isAuthenticated]);

  const handleTurnChange = (index: number, field: 'startTime' | 'endTime', value: string) => {
    const newTurns = [...turns];
    newTurns[index] = { ...newTurns[index], [field]: value };
    setTurns(newTurns);
  };

  const saveTurns = async () => {
    await setDoc(doc(db, 'config', 'general'), { turns }, { merge: true });
    alert("Horarios guardados correctamente.");
  };

  const saveLists = async () => {
    const subjects = subjectsInput.split(/[\n,]+/).map(s => s.trim()).filter(s => s.length > 0);
    
    await setDoc(doc(db, 'config', 'general'), { 
      subjects: Array.from(new Set(subjects)).sort() 
    }, { merge: true });
    alert("Lista de asignaturas guardada correctamente.");
  };

  const addGroup = async (e: React.FormEvent | React.KeyboardEvent | React.MouseEvent) => {
    e?.preventDefault?.();
    const name = newGroupName.trim();
    if (!name) return;
    
    const exists = groups.some(g => g.name.toLowerCase() === name.toLowerCase());
    if (exists) {
      alert("Ya existe un grupo con ese nombre.");
      return;
    }

    try {
      await addDoc(collection(db, 'groups'), {
        name,
        level: newGroupLevel
      });
      setNewGroupName('');
    } catch (err: any) {
      console.error('Error adding group:', err);
      alert('Error al añadir grupo: ' + err.message);
    }
  };

  const deleteGroup = async (id: string) => {
    if (window.confirm("¿Seguro que quieres borrar este grupo?")) {
      try {
        await deleteDoc(doc(db, 'groups', id));
      } catch (err) {
        console.error("Error borrando grupo:", err);
      }
    }
  };

  const addTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newTeacherName.trim();
    if (!name) return;

    const exists = teachers.some(t => t.name.toLowerCase() === name.toLowerCase());
    if (exists) {
      setTeacherError("Ya existe un docente con este nombre.");
      return;
    }

    try {
      await addDoc(collection(db, 'teachers'), {
        name,
        email: newTeacherEmail.trim(),
        availability: [],
        active: true
      });
      setNewTeacherName('');
      setNewTeacherEmail('');
      setTeacherError('');
    } catch (err) {
      console.error(err);
    }
  };

  const addBulkTeachers = async () => {
    const lines = bulkTeachersInput.split('\n').map(s => s.trim()).filter(s => s.length > 0);
    if (lines.length === 0) return;

    let addedCount = 0;
    for (const name of lines) {
      const exists = teachers.some(t => t.name.toLowerCase() === name.toLowerCase());
      if (!exists) {
        try {
          await addDoc(collection(db, 'teachers'), {
            name,
            email: '',
            availability: [],
            active: true
          });
          addedCount++;
        } catch (err) {
          console.error("Error adding bulk teacher:", err);
        }
      }
    }
    
    setBulkTeachersInput('');
    setAlertDialog({ isOpen: true, message: `Se han importado ${addedCount} docentes correctamente. Los docentes que ya existían se han ignorado para evitar duplicados.` });
  };

  const toggleTeacherStatus = async (teacher: Teacher) => {
    if (!teacher.id) return;
    const isDeactivating = teacher.active !== false;
    await updateDoc(doc(db, 'teachers', teacher.id), { active: !isDeactivating });
  };

  const saveTeacherName = async (teacherId: string) => {
    const name = editingTeacherName.trim();
    if (!name) return;
    
    // Check if another teacher has the same name
    const exists = teachers.some(t => t.id !== teacherId && t.name.toLowerCase() === name.toLowerCase());
    if (exists) {
      setAlertDialog({ isOpen: true, message: "Ya existe otro docente con este nombre." });
      return;
    }

    try {
      await updateDoc(doc(db, 'teachers', teacherId), { name });
      setEditingTeacherId(null);
      setEditingTeacherName('');
    } catch (err) {
      console.error(err);
    }
  };

  const updateTeacherShift = async (teacherId: string, shift: 'mañana' | 'tarde') => {
    try {
      await updateDoc(doc(db, 'teachers', teacherId), { shift, availability: [] }); // Reset availability when shift changes
    } catch (err) {
      console.error(err);
    }
  };

  const toggleAvailability = async (teacher: Teacher, day: number, period: number) => {
    if (!teacher.id) return;
    const current = teacher.availability || [];
    const existingIndex = current.findIndex(a => Number(a.dayOfWeek) === Number(day) && Number(a.period) === Number(period));
    
    let newAvailability;
    if (existingIndex >= 0) {
      const existing = current[existingIndex];
      if (!existing.type || existing.type === 'regular') {
        newAvailability = [...current];
        newAvailability[existingIndex] = { ...existing, type: 'biblioteca' };
      } else {
        newAvailability = current.filter((_, idx) => idx !== existingIndex);
      }
    } else {
      if (current.length >= 3) {
        setAlertDialog({ isOpen: true, message: "Máximo 3 horas de guardia semanales permitidas." });
        return;
      }
      newAvailability = [...current, { dayOfWeek: day, period, type: 'regular' }];
    }

    try {
      await updateDoc(doc(db, 'teachers', teacher.id), { availability: newAvailability });
    } catch (err) {
      console.error(err);
    }
  };

  const deleteGuardia = async (guardiaId: string) => {
    if (window.confirm('¿Seguro que quieres borrar esta guardia de forma permanente?')) {
      try {
        await deleteDoc(doc(db, 'guardias', guardiaId));
      } catch (err) {
        console.error('Error borrando guardia:', err);
      }
    }
  };

  const resetGuardias = async () => {
    setConfirmDialog({
      isOpen: true,
      title: "Reiniciar Guardias",
      message: "🚨 ATENCIÓN: Esta acción borrará TODO el historial de guardias de forma permanente. \n\n¿Estás completamente seguro de que quieres limpiar el registro actual del curso?",
      onConfirm: async () => {
        setConfirmDialog(null);
        try {
          for (const guardia of guardias) {
            if (guardia.id) {
              await deleteDoc(doc(db, 'guardias', guardia.id));
            }
          }
          setAlertDialog({ isOpen: true, message: "El historial de guardias se ha reiniciado correctamente." });
        } catch (err) {
          console.error('Error borrando guardias:', err);
          setAlertDialog({ isOpen: true, message: "Hubo un error al borrar las guardias." });
        }
      }
    });
  };

  const resetTeachers = async () => {
    setConfirmDialog({
      isOpen: true,
      title: "Reiniciar Docentes",
      message: "🚨 ATENCIÓN: Esta acción borrará a TODOS los docentes del sistema y sus horarios. \n\nEsto está pensado para usarse al inicio de un nuevo año escolar. ¿Estás seguro de continuar?",
      onConfirm: async () => {
        setConfirmDialog(null);
        try {
          for (const teacher of teachers) {
            if (teacher.id) {
              await deleteDoc(doc(db, 'teachers', teacher.id));
            }
          }
          setAlertDialog({ isOpen: true, message: "El listado de docentes se ha reiniciado correctamente." });
        } catch (err) {
          console.error('Error borrando docentes:', err);
          setAlertDialog({ isOpen: true, message: "Hubo un error al borrar los docentes." });
        }
      }
    });
  };

  const addAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    const email = newAdminEmail.trim().toLowerCase();
    if (!email) return;

    if (admins.some(a => a.email === email)) {
      setAlertDialog({ isOpen: true, message: "Este administrador ya existe." });
      return;
    }

    try {
      await setDoc(doc(db, 'admins', email), {
        addedAt: new Date().toISOString()
      });
      setNewAdminEmail('');
    } catch (err) {
      console.error("Error added admin:", err);
      setAlertDialog({ isOpen: true, message: "Error al añadir administrador." });
    }
  };

  const removeAdmin = async (email: string) => {
    try {
      await deleteDoc(doc(db, 'admins', email));
    } catch (err) {
      console.error("Error removing admin:", err);
      setAlertDialog({ isOpen: true, message: "Error al eliminar administrador." });
    }
  };

  const toggleAutoAssign = async (enabled: boolean) => {
    setAutoAssignEnabled(enabled);
    try {
      await setDoc(doc(db, 'config', 'general'), { autoAssignEnabled: enabled }, { merge: true });
    } catch (err) {
      console.error("Error updating autoAssignEnabled:", err);
      setAlertDialog({ isOpen: true, message: "Error al actualizar la configuración de asignación automática." });
    }
  };

  const handleSelectExtraTeacher = (teacherId: string) => {
    setExtraTeacherId(teacherId);
    const teacher = teachers.find(t => t.id === teacherId);
    if (teacher?.availability && teacher.availability.length > 0) {
      const sortedSlots = [...teacher.availability].sort((a, b) => {
        if (Number(a.dayOfWeek) !== Number(b.dayOfWeek)) {
          return Number(a.dayOfWeek) - Number(b.dayOfWeek);
        }
        return Number(a.period) - Number(b.period);
      });
      const firstSlot = sortedSlots[0];
      setExtraPeriod(Number(firstSlot.period));
      setExtraDateStr(getMostRecentDateForWeekday(Number(firstSlot.dayOfWeek)));
    }
  };

  const jumpToAddExtra = (teacher?: Teacher) => {
    if (teacher?.id) {
      handleSelectExtraTeacher(teacher.id);
    }
    extraSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const addExtraGuardias = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extraTeacherId) {
      setAlertDialog({ isOpen: true, message: "Selecciona el docente al que deseas añadir la guardia." });
      return;
    }
    const qty = Math.max(1, Math.min(20, Number(extraQuantity) || 1));
    const periodNum = Number(extraPeriod);
    if (!periodNum || periodNum < 1 || periodNum > 12) {
      setAlertDialog({ isOpen: true, message: "Selecciona un turno válido (1 al 12)." });
      return;
    }

    setIsSavingExtra(true);
    try {
      const baseTimestamp = Date.now();
      const noteText = extraNotes.trim() || 'Guardia no contabilizada añadida por Administración';
      for (let i = 0; i < qty; i++) {
        await addDoc(collection(db, 'guardias'), {
          absentTeacherId: extraAbsentTeacherId || 'ajuste-manual',
          substituteTeacherId: extraTeacherId,
          dateStr: extraDateStr || format(new Date(), 'yyyy-MM-dd'),
          period: periodNum,
          group: 'Guardia no contabilizada',
          level: extraLevel,
          subject: 'Ajuste manual',
          task: noteText,
          status: 'assigned',
          assignedBy: 'manual',
          isExtra: true,
          createdAt: baseTimestamp + i,
        });
      }

      const teacherName = teachers.find(t => t.id === extraTeacherId)?.name || 'el docente';
      const savedDayNum = getDayOfWeekFromDateStr(extraDateStr || format(new Date(), 'yyyy-MM-dd'));
      const savedDayLabel = savedDayNum >= 1 && savedDayNum <= 5 ? days[savedDayNum - 1] : '';
      setExtraQuantity(1);
      setExtraNotes('');
      setExtraAbsentTeacherId('');
      setAlertDialog({
        isOpen: true,
        message: `Se ${qty === 1 ? 'ha añadido 1 guardia no contabilizada' : `han añadido ${qty} guardias no contabilizadas`} a ${teacherName} en ${savedDayLabel ? `${savedDayLabel} · ` : ''}Turno ${periodNum}.`,
      });
    } catch (err) {
      console.error("Error adding extra guardias:", err);
      setAlertDialog({ isOpen: true, message: "Error al guardar las guardias no contabilizadas." });
    } finally {
      setIsSavingExtra(false);
    }
  };

  const days = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'];
  const periods = [1, 2, 3, 4, 5, 6];

  const handleLogin = async () => {
    try {
      const provider = new GoogleAuthProvider();
      // Optional: force prompt or set custom parameters
      await signInWithPopup(auth, provider);
    } catch (err: any) {
      console.error(err);
      if (err.code === 'auth/popup-blocked') {
        setAlertDialog({ 
          isOpen: true, 
          message: "El navegador ha bloqueado la ventana de Google. Por favor, abre la aplicación en una pestaña nueva (icono superior derecho) o permite las ventanas emergentes." 
        });
      } else if (err.code !== 'auth/cancelled-popup-request') {
        setAlertDialog({ isOpen: true, message: "Error al iniciar sesión." });
      }
    }
  };

  if (authLoading) {
    return (
      <div className="flex justify-center items-center py-20">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600"></div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="max-w-md mx-auto mt-12 bg-white p-8 rounded-xl shadow-sm border border-slate-200 animate-in fade-in duration-500">
        <h2 className="text-xl font-semibold text-slate-900 mb-6 text-center">Acceso a Administración</h2>
        <div className="space-y-4">
          <p className="text-sm text-slate-500 text-center mb-4">
            Inicia sesión con una cuenta de administrador autorizada.
          </p>
          <Button onClick={handleLogin} className="w-full flex items-center justify-center gap-2">
            Iniciar sesión con Google
          </Button>
          {currentUser && !isAuthenticated && (
            <p className="text-sm text-red-500 text-center mt-4">
              La cuenta {currentUser.email} no tiene permisos de administración.
              <button className="text-indigo-600 hover:underline ml-1 block mt-2 text-center w-full" onClick={() => signOut(auth)}>Cerrar sesión y probar con otra</button>
            </p>
          )}
        </div>
      </div>
    );
  }

  const exportToPDF = () => {
    const doc = new jsPDF();
    doc.setFontSize(16);
    doc.text('Reporte Analítico y Registro Global de Guardias', 14, 15);
    doc.setFontSize(10);
    doc.text(`Generado el ${format(new Date(), 'dd/MM/yyyy HH:mm')}`, 14, 22);
    
    let currentY = 28;

    // --- 0. Métricas Globales / Resumen Ejecutivo ---
    const totalGuardias = guardias.length;
    const cubiertas = guardias.filter(g => g.status === 'assigned' && g.substituteTeacherId && g.substituteTeacherId !== 'aula-libre' && g.substituteTeacherId !== 'guardia-biblioteca').length;
    const biblioteca = guardias.filter(g => g.substituteTeacherId === 'guardia-biblioteca').length;
    const aulaLibre = guardias.filter(g => g.substituteTeacherId === 'aula-libre').length;
    const pendientes = guardias.filter(g => g.status === 'pending').length;

    autoTable(doc, {
      startY: currentY,
      head: [['Total Ausencias', 'Cubiertas (Docente)', 'Guardia Biblioteca', 'Aula Libre', 'Pendientes']],
      body: [[
        totalGuardias.toString(),
        `${cubiertas} (${totalGuardias > 0 ? Math.round((cubiertas / totalGuardias) * 100) : 0}%)`,
        `${biblioteca} (${totalGuardias > 0 ? Math.round((biblioteca / totalGuardias) * 100) : 0}%)`,
        `${aulaLibre} (${totalGuardias > 0 ? Math.round((aulaLibre / totalGuardias) * 100) : 0}%)`,
        `${pendientes}`
      ]],
      theme: 'plain',
      headStyles: { fillColor: [243, 244, 246], textColor: [31, 41, 55], fontStyle: 'bold' },
      bodyStyles: { fontSize: 10, fontStyle: 'bold' },
      didDrawPage: (data) => {
        if (data.cursor) currentY = data.cursor.y;
      }
    });

    currentY += 10;

    // --- 1. Distribución por Día de la Semana y por Turno / Hora ---
    doc.setFontSize(13);
    doc.text('Análisis de Ausencias por Día y Turno', 14, currentY);
    currentY += 6;

    const dayNames = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
    const dayCounts: Record<string, number> = { 'Lunes': 0, 'Martes': 0, 'Miércoles': 0, 'Jueves': 0, 'Viernes': 0 };
    
    const periodCounts: Record<number, number> = {};

    guardias.forEach(g => {
      try {
        const d = parseISO(g.dateStr);
        const dayName = dayNames[d.getDay()];
        if (dayCounts[dayName] !== undefined) {
          dayCounts[dayName]++;
        }
      } catch (e) {}

      const p = Number(g.period);
      periodCounts[p] = (periodCounts[p] || 0) + 1;
    });

    const dayRow = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'].map(d => `${dayCounts[d] || 0} ausencias`);
    
    autoTable(doc, {
      startY: currentY,
      head: [['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes']],
      body: [dayRow],
      theme: 'grid',
      headStyles: { fillColor: [99, 102, 241] },
      bodyStyles: { fontSize: 9, halign: 'center' },
      didDrawPage: (data) => {
        if (data.cursor) currentY = data.cursor.y;
      }
    });

    currentY += 8;

    // Turnos ordenados
    const activePeriods = (Array.from(new Set(guardias.map(g => Number(g.period)))) as number[]).sort((a: number, b: number) => a - b);
    if (activePeriods.length > 0) {
      const periodHeaders = activePeriods.map((p: number) => `Turno ${p}`);
      const periodRow = activePeriods.map((p: number) => `${periodCounts[p] || 0}`);

      autoTable(doc, {
        startY: currentY,
        head: [periodHeaders],
        body: [periodRow],
        theme: 'striped',
        headStyles: { fillColor: [79, 70, 229] },
        bodyStyles: { fontSize: 9, halign: 'center' },
        didDrawPage: (data) => {
          if (data.cursor) currentY = data.cursor.y;
        }
      });
      currentY += 10;
    }

    // --- 2. Distribución por Etapa Educativa y Grupos con más Guardias ---
    if (currentY > 230) {
      doc.addPage();
      currentY = 20;
    }

    doc.setFontSize(13);
    doc.text('Distribución por Etapa Educativa y Grupos Afectados', 14, currentY);
    currentY += 6;

    const levelCounts: Record<string, number> = {
      'ESO': 0,
      'Bachillerato': 0,
      'FP Básica': 0,
      'FP (M/S)': 0,
      'Sin clasificar': 0
    };

    const groupCounts: Record<string, { count: number; level: string }> = {};

    guardias.forEach(g => {
      const lvl = g.level || 'Sin clasificar';
      if (lvl === 'FP Media' || lvl === 'FP Superior') {
        levelCounts['FP (M/S)']++;
      } else if (levelCounts[lvl] !== undefined) {
        levelCounts[lvl]++;
      } else {
        levelCounts['Sin clasificar']++;
      }

      if (!g.isExtra) {
        const grp = g.group || 'Sin especificar';
        if (!groupCounts[grp]) {
          groupCounts[grp] = { count: 0, level: g.level || '---' };
        }
        groupCounts[grp].count++;
      }
    });

    const levelBody = [[
      `${levelCounts['ESO']}`,
      `${levelCounts['Bachillerato']}`,
      `${levelCounts['FP Básica']}`,
      `${levelCounts['FP (M/S)']}`,
      `${levelCounts['Sin clasificar']}`
    ]];

    autoTable(doc, {
      startY: currentY,
      head: [['ESO', 'Bachillerato', 'FP Básica', 'FP (Media/Superior)', 'Sin Clasificar']],
      body: levelBody,
      theme: 'grid',
      headStyles: { fillColor: [147, 51, 234] },
      bodyStyles: { fontSize: 9, halign: 'center' },
      didDrawPage: (data) => {
        if (data.cursor) currentY = data.cursor.y;
      }
    });

    currentY += 8;

    // Top 5 Grupos Afectados
    const sortedGroups = Object.entries(groupCounts)
      .map(([group, data]) => ({ group, count: data.count, level: data.level }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    if (sortedGroups.length > 0) {
      const groupBody = sortedGroups.map(g => [g.group, g.level, g.count.toString()]);
      autoTable(doc, {
        startY: currentY,
        head: [['Grupo / Clase', 'Etapa', 'Total Guardias Generadas']],
        body: groupBody,
        theme: 'striped',
        headStyles: { fillColor: [124, 58, 237] },
        bodyStyles: { fontSize: 9 },
        didDrawPage: (data) => {
          if (data.cursor) currentY = data.cursor.y;
        }
      });
      currentY += 12;
    }

    // --- 3. Resumen por Profesor (Cubiertas vs Generadas) ---
    if (currentY > 220) {
      doc.addPage();
      currentY = 20;
    }

    doc.setFontSize(13);
    doc.text('Balance y Resumen por Docente', 14, currentY);
    currentY += 6;
    
    const summaryData: any[] = [];
    
    teachers.forEach(teacher => {
      // Guardias asignadas como sustituto (excluyendo aula libre y biblio)
      const realizadas = guardias.filter(g => g.status === 'assigned' && g.substituteTeacherId === teacher.id).length;
      // Guardias generadas por su ausencia
      const generadas = guardias.filter(g => g.absentTeacherId === teacher.id).length;

      if (realizadas === 0 && generadas === 0) return; // Omitir docentes sin actividad
      
      const balance = realizadas - generadas;
      const balanceStr = balance > 0 ? `+${balance}` : `${balance}`;

      summaryData.push([
        teacher.name,
        realizadas.toString(),
        generadas.toString(),
        balanceStr
      ]);
    });

    // Ordenar por guardias generadas (ausencias) descendente para identificar mayor volumen
    summaryData.sort((a, b) => Number(b[2]) - Number(a[2]));

    const summaryHeaders = ['Docente', 'Guardias Realizadas', 'Ausencias Generadas', 'Balance Neto'];
    
    if (summaryData.length > 0) {
      autoTable(doc, {
        startY: currentY,
        head: [summaryHeaders],
        body: summaryData,
        theme: 'grid',
        headStyles: { fillColor: [79, 70, 229] },
        didDrawPage: (data) => {
          if (data.cursor) currentY = data.cursor.y;
        }
      });
      currentY += 12;
    } else {
      doc.setFontSize(10);
      doc.text('No hay registro de actividad de docentes.', 14, currentY);
      currentY += 12;
    }

    // --- 4. Detalles por Mes ---
    const guardiasByMonth: Record<string, Guardia[]> = {};
    guardias.forEach(g => {
      const monthKey = format(parseISO(g.dateStr), 'MMMM yyyy', { locale: es });
      const capitalizedMonthKey = monthKey.charAt(0).toUpperCase() + monthKey.slice(1);
      if (!guardiasByMonth[capitalizedMonthKey]) guardiasByMonth[capitalizedMonthKey] = [];
      guardiasByMonth[capitalizedMonthKey].push(g);
    });

    const sortedMonths = Object.keys(guardiasByMonth).sort((a, b) => {
      const dateA = parseISO(guardiasByMonth[a][0].dateStr).getTime();
      const dateB = parseISO(guardiasByMonth[b][0].dateStr).getTime();
      return dateB - dateA;
    });

    sortedMonths.forEach(month => {
      if (currentY > 230) {
        doc.addPage();
        currentY = 20;
      }

      doc.setFontSize(13);
      doc.text(`Detalle de Ausencias y Sustituciones - ${month}`, 14, currentY);
      currentY += 6;

      const groupGuardias = guardiasByMonth[month];
      
      const tableData = groupGuardias.map(g => {
        const absent = g.absentTeacherId === 'ajuste-manual'
          ? 'Ajuste manual (Extra)'
          : (teachers.find(t => t.id === g.absentTeacherId)?.name || 'Desconocido');
        const substitute = g.substituteTeacherId === 'aula-libre' 
          ? 'Aula libre' 
          : g.substituteTeacherId === 'guardia-biblioteca' 
          ? 'Guardia Biblioteca' 
          : (teachers.find(t => t.id === g.substituteTeacherId)?.name || (g.status === 'pending' ? '---' : 'Desconocido'));
        const dateStr = format(parseISO(g.dateStr), 'dd/MM/yyyy');
        return [
          dateStr,
          `Turno ${g.period}`,
          g.group,
          absent,
          substitute,
          g.status === 'pending' ? 'Pendiente' : (g.isExtra ? 'Cubierta (Extra)' : 'Cubierta')
        ];
      });

      autoTable(doc, {
        startY: currentY,
        head: [['Fecha', 'Turno', 'Grupo', 'Docente Ausente', 'Guardia / Sustituto', 'Estado']],
        body: tableData,
        theme: 'striped',
        didDrawPage: (data) => {
          if (data.cursor) currentY = data.cursor.y;
        }
      });
      currentY += 12;
    });

    doc.save(`reporte_global_guardias_${format(new Date(), 'yyyyMMdd_HHmm')}.pdf`);
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      
      <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Panel de Administración</h2>
            {currentUser && <p className="text-sm text-slate-500">Sesión iniciada como: <span className="font-medium text-slate-700">{currentUser.email}</span></p>}
          </div>
          <div className="flex flex-wrap gap-2 w-full sm:w-auto">
            <Button onClick={() => jumpToAddExtra()} variant="secondary" className="flex items-center gap-2 flex-1 sm:flex-none justify-center">
              <ClipboardPlus className="w-4 h-4 text-indigo-600" />
              <span>Guardias Extra</span>
            </Button>
            <Button onClick={exportToPDF} variant="secondary" className="flex items-center gap-2 flex-1 sm:flex-none justify-center">
              <Download className="w-4 h-4" />
              <span>Exportar PDF</span>
            </Button>
            <Button onClick={() => signOut(auth)} variant="outline" className="flex items-center gap-2 flex-1 sm:flex-none justify-center border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700">
              <LogOut className="w-4 h-4" />
              <span>Salir</span>
            </Button>
          </div>
        </div>
      </div>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
        <h2 className="text-lg font-semibold text-slate-900 mb-4 flex items-center gap-2">
          <Clock className="h-5 w-5 text-indigo-600" />
          Configurar Horarios de Turnos
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {turns.map((turn, i) => (
            <div key={turn.period} className="flex items-center gap-3 p-3 bg-slate-50 rounded-lg border border-slate-200">
              <span className="font-semibold text-slate-700 w-16">Turno {turn.period}</span>
              <Input type="time" value={turn.startTime} onChange={(e) => handleTurnChange(i, 'startTime', e.target.value)} className="w-auto h-8 px-2 py-1 text-sm bg-white" />
              <span className="text-slate-400">-</span>
              <Input type="time" value={turn.endTime} onChange={(e) => handleTurnChange(i, 'endTime', e.target.value)} className="w-auto h-8 px-2 py-1 text-sm bg-white" />
            </div>
          ))}
        </div>
        <div className="mt-4 flex justify-end">
          <Button onClick={saveTurns}>Guardar Horarios</Button>
        </div>
      </div>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-slate-900 flex items-center gap-2">
              <Zap className="h-5 w-5 text-indigo-600" />
              Asignación Automática Diaria
            </h2>
            <p className="text-sm text-slate-500 max-w-2xl">
              Habilita en el Tablón de Guardias el botón para repartir automáticamente a primera hora las ausencias pendientes del día entre los docentes de guardia disponibles, de forma equitativa y con aviso si hay déficit.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${autoAssignEnabled ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-500'}`}>
              {autoAssignEnabled ? 'Activado' : 'Desactivado (100% Manual)'}
            </span>
            <button
              type="button"
              onClick={() => toggleAutoAssign(!autoAssignEnabled)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-indigo-600 focus:ring-offset-2 ${
                autoAssignEnabled ? 'bg-indigo-600' : 'bg-slate-300'
              }`}
              role="switch"
              aria-checked={autoAssignEnabled}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                  autoAssignEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>
        {!autoAssignEnabled && (
          <div className="mt-3 text-xs text-slate-500 bg-slate-50 p-3 rounded-lg border border-slate-200">
            💡 <strong>Modo actual:</strong> El sistema funciona de manera 100% manual como hasta ahora. Al activar este interruptor, Jefatura dispondrá del botón para asignar las guardias del día con un solo clic.
          </div>
        )}
      </div>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
        <h2 className="text-lg font-semibold text-slate-900 mb-4 flex items-center gap-2">
          <UserPlus className="h-5 w-5 text-indigo-600" />
          Añadir Docentes
        </h2>
        
        <div className="space-y-6">
          <div>
            <h3 className="text-sm font-medium text-slate-900 mb-2">Añadir Individual</h3>
            <form onSubmit={addTeacher} className="flex flex-col gap-2">
              <div className="flex flex-wrap sm:flex-nowrap gap-3">
                <Input 
                  value={newTeacherName} 
                  onChange={e => {
                    setNewTeacherName(e.target.value);
                    if (teacherError) setTeacherError('');
                  }} 
                  placeholder="Nombre del docente..."
                  className={`max-w-[200px] sm:max-w-[250px] ${teacherError ? 'border-red-500 focus:ring-red-500/20' : ''}`}
                />
                <Input
                  type="email"
                  value={newTeacherEmail || ''}
                  onChange={e => setNewTeacherEmail(e.target.value)}
                  placeholder="Correo (opcional)"
                  className="max-w-[200px] sm:max-w-[250px]"
                />
                <Button type="submit">Añadir</Button>
              </div>
              {teacherError && <p className="text-sm text-red-500 font-medium">{teacherError}</p>}
            </form>
          </div>

          <div className="pt-4 border-t border-slate-100">
            <h3 className="text-sm font-medium text-slate-900 mb-2">Importación Masiva (Pegar desde Excel)</h3>
            <p className="text-xs text-slate-500 mb-3">Pega una lista de nombres de profesores (uno por línea). Los correos y horarios se podrán configurar más adelante.</p>
            <div className="flex flex-col items-end gap-3 max-w-lg">
              <textarea
                className="w-full border border-slate-300 rounded-md p-2 h-32 focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
                value={bulkTeachersInput}
                onChange={e => setBulkTeachersInput(e.target.value)}
                placeholder="Ejército de Dumbledore&#10;Minerva McGonagall&#10;Severus Snape..."
              />
              <Button onClick={addBulkTeachers} variant="secondary">Importar Lista</Button>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
        <h2 className="text-lg font-semibold text-slate-900 mb-4 flex items-center gap-2">
          <Edit2 className="h-5 w-5 text-indigo-600" />
          Configurar Etapas y Grupos
        </h2>
        <p className="text-sm text-slate-500 mb-4">Añade los grupos oficiales del centro y asigna su etapa educativa. Esto permitirá generar estadísticas precisas sobre qué etapas generan o cubren más guardias.</p>
        
        <div className="flex flex-col sm:flex-row gap-3 mb-6">
          <Input 
            value={newGroupName} 
            onChange={e => setNewGroupName(e.target.value)} 
            placeholder="Nombre del grupo (Ej. 3º ESO A)"
            className="flex-grow max-w-sm"
            onKeyDown={(e) => { if(e.key === 'Enter') addGroup(e as any) }}
          />
          <select 
            value={newGroupLevel} 
            onChange={e => setNewGroupLevel(e.target.value as EducationLevel)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          >
            <option value="ESO">ESO</option>
            <option value="Bachillerato">Bachillerato</option>
            <option value="FP Básica">FP Básica</option>
            <option value="FP Media">FP Media</option>
            <option value="FP Superior">FP Superior</option>
          </select>
          <Button type="button" onClick={addGroup}>Añadir Grupo</Button>
        </div>

        <div className="overflow-y-auto max-h-60 border border-slate-200 rounded-lg">
          <table className="w-full text-left text-sm text-slate-600">
            <thead className="bg-slate-50 text-slate-700 font-medium sticky top-0">
              <tr>
                <th className="px-4 py-2 border-b border-slate-200">Grupo</th>
                <th className="px-4 py-2 border-b border-slate-200">Etapa Educativa</th>
                <th className="px-4 py-2 border-b border-slate-200 w-16 text-center">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {groups.sort((a, b) => a.name.localeCompare(b.name)).map(g => (
                <tr key={g.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2 font-medium">{g.name}</td>
                  <td className="px-4 py-2">
                    <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-800">
                      {g.level}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-center">
                    <button onClick={() => deleteGroup(g.id!)} className="text-slate-400 hover:text-red-600 p-1 rounded hover:bg-red-50">
                      <X className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
              {groups.length === 0 && <tr><td colSpan={3} className="px-4 py-4 text-center text-slate-500">No hay grupos configurados</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
        <h2 className="text-lg font-semibold text-slate-900 mb-4 flex items-center gap-2">
          <Edit2 className="h-5 w-5 text-indigo-600" />
          Configurar Asignaturas
        </h2>
        <p className="text-sm text-slate-500 mb-4">Pega aquí el listado de asignaturas para que aparezcan en el formulario de nueva guardia (se separarán por comas y saltos de línea automáticamente).</p>
        <div className="flex flex-col items-end gap-3 max-w-2xl">
          <textarea
            className="w-full border border-slate-300 rounded-md p-2 h-32 focus:ring-indigo-500 focus:border-indigo-500 sm:text-sm"
            value={subjectsInput}
            onChange={e => setSubjectsInput(e.target.value)}
            placeholder="Ej: Matemáticas, Lengua, Inglés..."
          />
          <Button onClick={saveLists}>Guardar Asignaturas</Button>
        </div>
      </div>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
        <h2 className="text-lg font-semibold text-slate-900 mb-4 flex items-center gap-2">
          <UserPlus className="h-5 w-5 text-indigo-600" />
          Cuentas de Administrador
        </h2>
        <p className="text-sm text-slate-500 mb-4">Añade los correos electrónicos de los usuarios que tendrán acceso al panel de administración (además de los administradores principales).</p>
        
        <form onSubmit={addAdmin} className="flex flex-col gap-2 mb-6">
          <div className="flex gap-3">
            <Input 
              type="email"
              value={newAdminEmail} 
              onChange={e => setNewAdminEmail(e.target.value)} 
              placeholder="Correo electrónico..."
              className="max-w-sm"
            />
            <Button type="submit" variant="secondary">Añadir Admin</Button>
          </div>
        </form>

        <div className="grid gap-2 max-w-sm">
          {admins.map(admin => (
            <div key={admin.email} className="flex justify-between items-center bg-slate-50 border border-slate-200 px-3 py-2 rounded-lg">
              <span className="text-sm font-medium text-slate-700">{admin.email}</span>
              <button onClick={() => removeAdmin(admin.email)} className="text-slate-400 hover:text-red-500 transition-colors p-1" title="Eliminar admin">
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
          {admins.length === 0 && <p className="text-sm text-slate-400 italic">No hay administradores adicionales.</p>}
        </div>
      </div>

      <div ref={extraSectionRef} className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 scroll-mt-24">
        <h2 className="text-lg font-semibold text-slate-900 mb-2 flex items-center gap-2">
          <ClipboardPlus className="h-5 w-5 text-indigo-600" />
          Añadir Guardias No Contabilizadas (Ajuste Manual)
        </h2>
        <p className="text-sm text-slate-500 mb-5">
          Registra guardias realizadas por docentes que no figuraban en el sistema. Se sumarán automáticamente al Balance de Guardias del turno seleccionado, a la asignación automática equitativa, al listado de docentes y al informe PDF (sin aparecer como pendientes en el tablón diario).
        </p>

        {(() => {
          const sortedActiveTeachers = [...teachers]
            .filter(t => t.active !== false)
            .sort((a, b) => a.name.localeCompare(b.name));
          const selectedExtraTeacher = teachers.find(t => t.id === extraTeacherId);
          const extraDayOfWeek = getDayOfWeekFromDateStr(extraDateStr);
          const allWeekdayNames: Record<number, string> = {
            1: 'Lunes', 2: 'Martes', 3: 'Miércoles', 4: 'Jueves', 5: 'Viernes', 6: 'Sábado', 7: 'Domingo'
          };
          const extraDayName = allWeekdayNames[extraDayOfWeek] || '';
          const currentCountInDayPeriod = extraTeacherId && extraDayOfWeek > 0
            ? guardias.filter(
                g =>
                  g.status === 'assigned' &&
                  g.substituteTeacherId === extraTeacherId &&
                  Number(g.period) === Number(extraPeriod) &&
                  getDayOfWeekFromDateStr(g.dateStr) === extraDayOfWeek
              ).length
            : 0;
          const sortedTeacherSlots = [...(selectedExtraTeacher?.availability || [])].sort((a, b) => {
            if (Number(a.dayOfWeek) !== Number(b.dayOfWeek)) {
              return Number(a.dayOfWeek) - Number(b.dayOfWeek);
            }
            return Number(a.period) - Number(b.period);
          });
          const matchesScheduledSlot = sortedTeacherSlots.some(
            a => Number(a.dayOfWeek) === extraDayOfWeek && Number(a.period) === Number(extraPeriod)
          );
          const extraGuardiasList = guardias.filter(g => g.isExtra);

          return (
            <div className="space-y-6">
              <form onSubmit={addExtraGuardias} className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-4">
                {selectedExtraTeacher && sortedTeacherSlots.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-slate-200/80">
                    <span className="text-xs font-semibold text-slate-600">Sus guardias en horario:</span>
                    {sortedTeacherSlots.map(slot => {
                      const dNum = Number(slot.dayOfWeek);
                      const pNum = Number(slot.period);
                      const isSelected = extraDayOfWeek === dNum && Number(extraPeriod) === pNum;
                      const slotCount = guardias.filter(
                        g =>
                          g.status === 'assigned' &&
                          g.substituteTeacherId === selectedExtraTeacher.id &&
                          Number(g.period) === pNum &&
                          getDayOfWeekFromDateStr(g.dateStr) === dNum
                      ).length;
                      return (
                        <button
                          key={`${dNum}-${pNum}`}
                          type="button"
                          onClick={() => {
                            setExtraPeriod(pNum);
                            setExtraDateStr(getMostRecentDateForWeekday(dNum));
                          }}
                          className={`text-xs px-2.5 py-1 rounded-md border transition-colors font-medium ${
                            isSelected
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                              : 'bg-white text-slate-700 border-slate-300 hover:border-indigo-400 hover:text-indigo-700'
                          }`}
                        >
                          {allWeekdayNames[dNum]} · Turno {pNum} {slot.type === 'biblioteca' ? '📚 ' : ''}({slotCount})
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="sm:col-span-2 lg:col-span-1">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Docente que realizó la guardia *</label>
                    <select
                      value={extraTeacherId}
                      onChange={e => handleSelectExtraTeacher(e.target.value)}
                      required
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    >
                      <option value="">Seleccionar docente...</option>
                      {sortedActiveTeachers.map(t => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Turno a contabilizar *</label>
                    <select
                      value={extraPeriod}
                      onChange={e => setExtraPeriod(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    >
                      {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(p => {
                        const matchingAvails = (selectedExtraTeacher?.availability || []).filter(a => Number(a.period) === p);
                        const scheduleHint = matchingAvails.length > 0
                          ? ` — ${matchingAvails.map(a => `${days[Number(a.dayOfWeek) - 1]?.slice(0, 3) || ''}${a.type === 'biblioteca' ? ' 📚' : ''}`).join(', ')}`
                          : '';
                        return (
                          <option key={p} value={p}>
                            Turno {p}{scheduleHint}
                          </option>
                        );
                      })}
                    </select>
                    {selectedExtraTeacher && extraDayName && (
                      <p className="text-[11px] text-indigo-700 mt-1 font-medium">
                        Actual en {extraDayName} · Turno {extraPeriod}: {currentCountInDayPeriod} guardia{currentCountInDayPeriod !== 1 ? 's' : ''}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Cantidad *</label>
                    <Input
                      type="number"
                      min={1}
                      max={20}
                      value={extraQuantity}
                      onChange={e => setExtraQuantity(Math.max(1, Math.min(20, Number(e.target.value) || 1)))}
                      className="bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Fecha (define el día) *</label>
                    <Input
                      type="date"
                      value={extraDateStr}
                      onChange={e => setExtraDateStr(e.target.value)}
                      className="bg-white"
                    />
                    {extraDayName && (
                      <p className={`text-[11px] mt-1 font-medium ${selectedExtraTeacher && sortedTeacherSlots.length > 0 && !matchesScheduledSlot ? 'text-amber-600' : 'text-slate-500'}`}>
                        Cuenta en: {extraDayName}
                        {selectedExtraTeacher && sortedTeacherSlots.length > 0 && !matchesScheduledSlot && ' (fuera de su horario habitual)'}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Etapa Educativa (opcional)</label>
                    <select
                      value={extraLevel}
                      onChange={e => setExtraLevel(e.target.value as EducationLevel)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    >
                      <option value="Sin clasificar">Sin clasificar</option>
                      <option value="ESO">ESO</option>
                      <option value="Bachillerato">Bachillerato</option>
                      <option value="FP Básica">FP Básica</option>
                      <option value="FP Media">FP Media</option>
                      <option value="FP Superior">FP Superior</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Docente ausente (opcional)</label>
                    <select
                      value={extraAbsentTeacherId}
                      onChange={e => setExtraAbsentTeacherId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    >
                      <option value="">No especificado (Ajuste manual)</option>
                      {sortedActiveTeachers.map(t => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Observación / Motivo (opcional)</label>
                    <Input
                      value={extraNotes}
                      onChange={e => setExtraNotes(e.target.value)}
                      placeholder="Ej: Guardia sin registro previo..."
                      className="bg-white"
                    />
                  </div>
                </div>

                <div className="flex justify-end pt-1">
                  <Button type="submit" disabled={isSavingExtra || !extraTeacherId} className="flex items-center gap-2">
                    <PlusCircle className="w-4 h-4" />
                    <span>{isSavingExtra ? 'Guardando...' : `Añadir ${extraQuantity > 1 ? `${extraQuantity} guardias` : 'guardia'}`}</span>
                  </Button>
                </div>
              </form>

              <div>
                <h3 className="text-sm font-semibold text-slate-800 mb-2 flex items-center justify-between">
                  <span>Guardias no contabilizadas registradas ({extraGuardiasList.length})</span>
                </h3>
                <div className="overflow-x-auto max-h-60 overflow-y-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-sm text-slate-600">
                    <thead className="bg-slate-50 text-slate-700 font-medium sticky top-0 z-10">
                      <tr>
                        <th className="px-4 py-2.5 border-b border-slate-200">Fecha</th>
                        <th className="px-4 py-2.5 border-b border-slate-200">Docente</th>
                        <th className="px-4 py-2.5 border-b border-slate-200">Turno</th>
                        <th className="px-4 py-2.5 border-b border-slate-200">Etapa</th>
                        <th className="px-4 py-2.5 border-b border-slate-200">Motivo / Ausente</th>
                        <th className="px-4 py-2.5 border-b border-slate-200 w-16 text-center">Borrar</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {extraGuardiasList.map(g => {
                        const subName = teachers.find(t => t.id === g.substituteTeacherId)?.name || 'Desconocido';
                        const absentName = g.absentTeacherId && g.absentTeacherId !== 'ajuste-manual'
                          ? teachers.find(t => t.id === g.absentTeacherId)?.name
                          : null;
                        const dateStrFormat = format(parseISO(g.dateStr), 'EEE dd/MM/yyyy', { locale: es });

                        return (
                          <tr key={g.id} className="hover:bg-slate-50 transition-colors">
                            <td className="px-4 py-2.5 font-medium text-slate-700 whitespace-nowrap capitalize">{dateStrFormat}</td>
                            <td className="px-4 py-2.5 font-medium text-slate-900">{subName}</td>
                            <td className="px-4 py-2.5 whitespace-nowrap">
                              <span className="inline-flex items-center px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-xs font-semibold">
                                Turno {g.period}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{g.level || 'Sin clasificar'}</td>
                            <td className="px-4 py-2.5 text-slate-500 text-xs">
                              {absentName && <span className="font-medium text-slate-700">Ausente: {absentName} · </span>}
                              {g.task}
                            </td>
                            <td className="px-4 py-2.5 text-center">
                              <button onClick={() => deleteGuardia(g.id!)} className="text-slate-400 hover:text-red-600 p-1 rounded-md hover:bg-red-50 transition-colors" title="Eliminar ajuste">
                                <X className="h-4 w-4 mx-auto" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                      {extraGuardiasList.length === 0 && (
                        <tr>
                          <td colSpan={6} className="px-4 py-5 text-center text-slate-400 text-xs">
                            No se ha añadido ninguna guardia no contabilizada manualmente.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          );
        })()}
      </div>

      <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
        <h2 className="text-lg font-semibold text-slate-900 mb-4 flex items-center gap-2">
          <Calendar className="h-5 w-5 text-indigo-600" />
          Historial de Guardias (Eliminar)
        </h2>
        <p className="text-sm text-slate-500 mb-4">Revisa las últimas guardias generadas y elimínalas si se han duplicado o creado por error.</p>
        <div className="overflow-x-auto max-h-96 overflow-y-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-sm text-slate-600">
            <thead className="bg-slate-50 text-slate-700 font-medium sticky top-0 shadow-sm z-10">
              <tr>
                <th className="px-4 py-3 border-b border-slate-200">Fecha</th>
                <th className="px-4 py-3 border-b border-slate-200">Turno</th>
                <th className="px-4 py-3 border-b border-slate-200">Ausente</th>
                <th className="px-4 py-3 border-b border-slate-200">Guardia</th>
                <th className="px-4 py-3 border-b border-slate-200 w-16 text-center">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {guardias.slice(0, 50).map(g => {
                const absent = g.absentTeacherId === 'ajuste-manual'
                  ? 'No registrado (Ajuste)'
                  : (teachers.find(t => t.id === g.absentTeacherId)?.name || 'Desconocido');
                const substitute = g.substituteTeacherId === 'aula-libre' ? 'Aula libre' : g.substituteTeacherId === 'guardia-biblioteca' ? 'Guardia de Biblioteca' : (teachers.find(t => t.id === g.substituteTeacherId)?.name || (g.status === 'pending' ? 'Pendiente' : 'Desconocido'));
                const dateStrFormat = format(parseISO(g.dateStr), 'dd/MM/yyyy');
                
                return (
                  <tr key={g.id} className="hover:bg-slate-50 transition-colors">
                    <td className="px-4 py-3 font-medium text-slate-700">{dateStrFormat}</td>
                    <td className="px-4 py-3 text-slate-500">{g.period}</td>
                    <td className="px-4 py-3 text-slate-900">
                      <span>{absent}</span>
                      {g.isExtra && (
                        <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-100 text-amber-800">
                          Extra
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-500">{substitute}</td>
                    <td className="px-4 py-3 text-center">
                      <button onClick={() => deleteGuardia(g.id!)} className="text-slate-400 hover:text-red-600 p-1.5 rounded-md hover:bg-red-50 transition-colors" title="Borrar guardia">
                        <X className="h-4 w-4 mx-auto" />
                      </button>
                    </td>
                  </tr>
                )
              })}
              {guardias.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">No hay guardias registradas.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="p-6 border-b border-slate-200">
          <h2 className="text-lg font-semibold text-slate-900">Listado de Docentes y Horarios de Guardia</h2>
          <p className="text-sm text-slate-500 mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>Asigna las horas de guardia haciendo clic en los turnos (1º clic: Guardia Aula, 2º clic: Guardia Biblioteca):</span>
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-700 font-medium"><span className="w-3 h-3 rounded bg-indigo-600 inline-block"></span> Guardia de Aula</span>
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-700 font-medium"><span className="w-3 h-3 rounded bg-purple-600 inline-block"></span> Guardia de Biblioteca</span>
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-slate-600">
            <thead className="bg-slate-50 text-slate-700 font-medium">
              <tr>
                <th className="px-6 py-4 border-b border-slate-200">Docente</th>
                <th className="px-4 py-4 border-b border-slate-200 w-32 text-center">Turno</th>
                <th className="px-6 py-4 border-b border-slate-200">Horas Asignadas</th>
                <th className="px-6 py-4 border-b border-slate-200 text-center" colSpan={5}>Guardias Cubiertas</th>
                <th className="px-4 py-4 border-b border-slate-200 w-24 text-center">Acción</th>
              </tr>
              <tr className="text-xs">
                <th className="px-6 py-2 border-b border-slate-200"></th>
                <th className="px-4 py-2 border-b border-slate-200"></th>
                <th className="px-6 py-2 border-b border-slate-200"></th>
                <th className="px-4 py-2 border-b border-slate-200 text-center bg-slate-100/50">Total</th>
                <th className="px-4 py-2 border-b border-slate-200 text-center bg-slate-100/50">ESO</th>
                <th className="px-4 py-2 border-b border-slate-200 text-center bg-slate-100/50">Bach.</th>
                <th className="px-4 py-2 border-b border-slate-200 text-center bg-slate-100/50">FP Básica</th>
                <th className="px-4 py-2 border-b border-slate-200 text-center bg-slate-100/50">FP (M/S)</th>
                <th className="px-4 py-2 border-b border-slate-200"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {teachers.map(teacher => {
                const completed = guardias.filter(g => g.status === 'assigned' && g.substituteTeacherId === teacher.id);
                const total = completed.length;
                const extraCount = completed.filter(g => g.isExtra).length;
                const esoCount = completed.filter(g => g.level === 'ESO').length;
                const bachCount = completed.filter(g => g.level === 'Bachillerato').length;
                const fpBasicaCount = completed.filter(g => g.level === 'FP Básica').length;
                const fpOtherCount = completed.filter(g => g.level === 'FP Media' || g.level === 'FP Superior').length;

                return (
                <tr key={teacher.id} className={`group hover:bg-slate-50 transition-colors ${teacher.active === false ? 'opacity-60 bg-slate-50' : ''}`}>
                  <td className="px-6 py-4 font-medium text-slate-900">
                    <div className="flex items-center gap-2">
                      {editingTeacherId === teacher.id ? (
                        <div className="flex items-center gap-2">
                          <Input
                            autoFocus
                            value={editingTeacherName}
                            onChange={(e) => setEditingTeacherName(e.target.value)}
                            className="h-8 max-w-[200px]"
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') saveTeacherName(teacher.id!);
                              if (e.key === 'Escape') setEditingTeacherId(null);
                            }}
                          />
                          <button onClick={() => saveTeacherName(teacher.id!)} className="p-1 text-emerald-600 hover:bg-emerald-50 rounded">
                            <Check className="w-4 h-4" />
                          </button>
                          <button onClick={() => setEditingTeacherId(null)} className="p-1 text-slate-400 hover:bg-slate-100 rounded">
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <span>{teacher.name}</span>
                          {teacher.active !== false && (
                            <button
                              onClick={() => {
                                setEditingTeacherId(teacher.id!);
                                setEditingTeacherName(teacher.name);
                              }}
                              className="p-1 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded opacity-0 group-hover:opacity-100 transition-opacity"
                              title="Editar nombre"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {teacher.active === false && <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-500 text-[10px] font-bold uppercase tracking-wider">Inactivo</span>}
                        </>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-4 text-center">
                    <select
                      value={teacher.shift || 'mañana'}
                      onChange={(e) => updateTeacherShift(teacher.id!, e.target.value as 'mañana' | 'tarde')}
                      disabled={teacher.active === false}
                      className="text-xs border border-slate-300 rounded px-2 py-1.5 focus:border-indigo-500 focus:outline-none bg-white text-slate-700 disabled:opacity-50 disabled:bg-slate-50"
                    >
                      <option value="mañana">Mañana</option>
                      <option value="tarde">Tarde</option>
                    </select>
                  </td>
                  <td className="px-6 py-4">
                    <div className="flex gap-4">
                      {days.map((day, dIdx) => {
                        const shiftPeriods = (teacher.shift || 'mañana') === 'tarde' ? [7, 8, 9, 10, 11, 12] : [1, 2, 3, 4, 5, 6];
                        return (
                        <div key={day} className="flex flex-col items-center gap-1">
                          <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">{day.slice(0,3)}</span>
                          <div className="flex flex-wrap gap-1 max-w-[80px] justify-center">
                            {shiftPeriods.map(p => {
                              const avail = (teacher.availability || []).find(a => Number(a.dayOfWeek) === dIdx + 1 && Number(a.period) === p);
                              const isActive = !!avail;
                              const isBiblio = avail?.type === 'biblioteca';
                              const dayPeriodCount = completed.filter(
                                g => Number(g.period) === p && getDayOfWeekFromDateStr(g.dateStr) === dIdx + 1
                              ).length;
                              return (
                                <button
                                  key={p}
                                  onClick={() => toggleAvailability(teacher, dIdx + 1, p)}
                                  disabled={teacher.active === false}
                                  className={`w-6 h-6 rounded-md text-xs font-medium flex items-center justify-center transition-all ${
                                    isBiblio
                                      ? 'bg-purple-600 text-white shadow-sm ring-1 ring-purple-300'
                                      : isActive
                                      ? 'bg-indigo-600 text-white shadow-sm'
                                      : 'bg-slate-100 text-slate-400 hover:bg-slate-200'
                                  } ${teacher.active === false ? 'cursor-not-allowed grayscale' : ''}`}
                                  title={`${day} · Turno ${p} (${isBiblio ? 'Guardia de Biblioteca' : isActive ? 'Guardia de Aula' : 'Sin guardia'})${dayPeriodCount > 0 ? ` — ${dayPeriodCount} cubierta${dayPeriodCount !== 1 ? 's' : ''}` : ''}`}
                                >
                                  {p > 6 ? p - 6 : p}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )})}
                    </div>
                  </td>
                  <td className="px-4 py-4 text-center">
                    <div className="flex flex-col items-center">
                      <span className="font-bold text-slate-800 text-base">{total > 0 ? total : '-'}</span>
                      {extraCount > 0 && (
                        <span className="text-[10px] font-medium text-indigo-600" title={`${extraCount} añadida${extraCount !== 1 ? 's' : ''} manualmente`}>
                          +{extraCount} extra
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-4 text-center text-slate-600">
                    {esoCount > 0 ? esoCount : '-'}
                  </td>
                  <td className="px-4 py-4 text-center text-slate-600">
                    {bachCount > 0 ? bachCount : '-'}
                  </td>
                  <td className="px-4 py-4 text-center text-slate-600">
                    {fpBasicaCount > 0 ? fpBasicaCount : '-'}
                  </td>
                  <td className="px-4 py-4 text-center text-slate-600">
                    {fpOtherCount > 0 ? fpOtherCount : '-'}
                  </td>
                  <td className="px-4 py-4 text-center">
                    <div className="flex items-center justify-center gap-1">
                      {teacher.active !== false && (
                        <button
                          onClick={() => jumpToAddExtra(teacher)}
                          className="text-indigo-500 hover:text-indigo-700 hover:bg-indigo-50 p-2 rounded-md transition-colors"
                          title="Añadir guardia no contabilizada"
                        >
                          <PlusCircle className="h-4 w-4" />
                        </button>
                      )}
                      <button onClick={() => toggleTeacherStatus(teacher)} className={`${teacher.active !== false ? 'text-orange-500 hover:text-orange-700 hover:bg-orange-50' : 'text-emerald-500 hover:text-emerald-700 hover:bg-emerald-50'} p-2 rounded-md transition-colors`} title={teacher.active !== false ? "Dar de baja" : "Reactivar"}>
                        {teacher.active !== false ? <Archive className="h-4 w-4" /> : <ArchiveRestore className="h-4 w-4" />}
                      </button>
                    </div>
                  </td>
                </tr>
                );
              })}
              {teachers.length === 0 && (
                <tr><td colSpan={4} className="px-6 py-8 text-center text-slate-500">No hay docentes registrados.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-red-50 rounded-xl p-6 border border-red-200 animate-in slide-in-from-bottom-4 duration-500 delay-200">
        <h2 className="text-lg font-bold text-red-700 flex items-center gap-2 mb-4">
          <AlertTriangle className="h-5 w-5" />
          Zona de Peligro
        </h2>
        <p className="text-sm text-red-600 mb-6 max-w-3xl">
          Estas acciones son destructivas y no se pueden deshacer. Están diseñadas para reiniciar el sistema al comienzo de un nuevo curso escolar.
        </p>
        <div className="flex flex-wrap gap-4">
          <Button variant="danger" onClick={resetGuardias}>
            Reiniciar Guardias (Fin de curso)
          </Button>
          <Button variant="danger" onClick={resetTeachers}>
            Reiniciar Plantilla (Nuevos docentes)
          </Button>
        </div>
      </div>

      {/* Custom Confirm Dialog */}
      {confirmDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 animate-in zoom-in-95 duration-200">
            <h3 className="text-lg font-bold text-slate-900 mb-2">{confirmDialog.title}</h3>
            <p className="text-slate-600 mb-6 whitespace-pre-wrap">{confirmDialog.message}</p>
            <div className="flex justify-end gap-3">
              <Button variant="secondary" onClick={() => setConfirmDialog(null)}>Cancelar</Button>
              <Button variant="danger" onClick={confirmDialog.onConfirm}>Confirmar y Borrar</Button>
            </div>
          </div>
        </div>
      )}

      {/* Custom Alert Dialog */}
      {alertDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white rounded-xl shadow-xl max-w-sm w-full p-6 text-center animate-in zoom-in-95 duration-200">
            <div className="mx-auto w-12 h-12 bg-indigo-100 text-indigo-600 rounded-full flex items-center justify-center mb-4">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <p className="text-slate-600 mb-6">{alertDialog.message}</p>
            <Button onClick={() => setAlertDialog(null)} className="w-full">Entendido</Button>
          </div>
        </div>
      )}

    </div>
  );
}
