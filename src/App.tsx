import React, { useState, useEffect } from 'react';
import { 
  auth, db, handleFirestoreError, OperationType 
} from './firebase';
import { 
  signInWithPopup, 
  GoogleAuthProvider, 
  onAuthStateChanged,
  User
} from 'firebase/auth';
import { 
  collection, 
  query, 
  where, 
  onSnapshot,
  setDoc,
  doc,
  getDocs
} from 'firebase/firestore';
import { Topic, UserProgress, Question } from './types';
import { generateQuestions } from './services/gemini';
import { 
  BookOpen, 
  ChevronRight, 
  Trophy, 
  LogOut, 
  ChevronLeft,
  HelpCircle,
  CheckCircle2,
  XCircle,
  Loader2,
  Info
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

// Utility for tailwind classes
function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean, error: Error | null }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('ErrorBoundary caught an error', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      let errorMessage = "Algo salió mal.";
      try {
        const parsedError = JSON.parse(this.state.error?.message || "{}");
        if (parsedError.error && parsedError.error.includes("Missing or insufficient permissions")) {
          errorMessage = "No tienes permisos para realizar esta acción o ver estos datos. Por favor, contacta al administrador.";
        }
      } catch (e) {
        // Not a JSON error
      }

      return (
        <div className="min-h-screen flex items-center justify-center bg-stone-50 p-6">
          <div className="max-w-md w-full bg-white rounded-3xl shadow-xl p-8 text-center border border-stone-100">
            <div className="w-20 h-20 bg-red-100 rounded-2xl flex items-center justify-center mx-auto mb-6">
              <XCircle className="w-10 h-10 text-red-600" />
            </div>
            <h1 className="text-2xl font-bold text-stone-800 mb-2">¡Ups!</h1>
            <p className="text-stone-500 mb-8">{errorMessage}</p>
            <button 
              onClick={() => window.location.reload()}
              className="w-full bg-stone-900 hover:bg-stone-800 text-white font-semibold py-4 rounded-2xl transition-all"
            >
              Reintentar
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState<UserProgress[]>([]);
  const [view, setView] = useState<'topics' | 'levels' | 'quiz'>('topics');
  const [selectedTopic, setSelectedTopic] = useState<Topic | null>(null);
  const [selectedLevel, setSelectedLevel] = useState<number | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [quizLoading, setQuizLoading] = useState(false);
  const [showExplanation, setShowExplanation] = useState(false);
  const [userAnswer, setUserAnswer] = useState<string>('');
  const [isAnswered, setIsAnswered] = useState(false);
  const [isCorrect, setIsCorrect] = useState<boolean | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (user) {
      const q = query(collection(db, 'progress'), where('uid', '==', user.uid));
      const unsubscribe = onSnapshot(q, (snapshot) => {
        const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as UserProgress));
        setProgress(data);
      }, (error) => {
        handleFirestoreError(error, OperationType.GET, 'progress');
      });
      return () => unsubscribe();
    }
  }, [user]);

  const handleLogin = async () => {
    const provider = new GoogleAuthProvider();
    try {
      await signInWithPopup(auth, provider);
    } catch (error) {
      console.error("Login failed", error);
    }
  };

  const handleLogout = () => auth.signOut();

  const startQuiz = async (topic: Topic, level: number) => {
    setQuizLoading(true);
    setSelectedTopic(topic);
    setSelectedLevel(level);
    setView('quiz');
    setCurrentQuestionIndex(0);
    setScore(0);
    setIsAnswered(false);
    setIsCorrect(null);
    setUserAnswer('');
    setShowExplanation(false);
    
    try {
      const q = await generateQuestions(topic, level);
      setQuestions(q);
    } catch (error) {
      console.error("Failed to generate questions", error);
    } finally {
      setQuizLoading(false);
    }
  };

  const submitAnswer = () => {
    if (!questions[currentQuestionIndex]) return;
    
    const correct = questions[currentQuestionIndex].correctAnswer.toString().toLowerCase().trim() === userAnswer.toLowerCase().trim();
    setIsCorrect(correct);
    setIsAnswered(true);
    if (correct) setScore(s => s + 1);
  };

  const nextQuestion = async () => {
    if (currentQuestionIndex < questions.length - 1) {
      setCurrentQuestionIndex(i => i + 1);
      setIsAnswered(false);
      setIsCorrect(null);
      setUserAnswer('');
      setShowExplanation(false);
    } else {
      // Quiz finished
      const finalPercentage = (score / questions.length) * 100;
      await saveProgress(finalPercentage);
      setView('levels');
    }
  };

  const saveProgress = async (percentage: number) => {
    if (!user || !selectedTopic || !selectedLevel) return;
    
    const existing = progress.find(p => p.topic === selectedTopic && p.level === selectedLevel);
    const highest = Math.max(existing?.highestPercentage || 0, percentage);
    
    const progressId = existing?.id || `${user.uid}-${selectedTopic}-${selectedLevel}`;
    try {
      await setDoc(doc(db, 'progress', progressId), {
        uid: user.uid,
        topic: selectedTopic,
        level: selectedLevel,
        highestPercentage: highest,
        completed: highest >= 80, // Consider completed if >= 80%
        updatedAt: new Date().toISOString()
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `progress/${progressId}`);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-50">
        <Loader2 className="w-8 h-8 animate-spin text-emerald-600" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-stone-50 p-6">
        <div className="max-w-md w-full bg-white rounded-3xl shadow-xl p-8 text-center border border-stone-100">
          <div className="w-20 h-20 bg-emerald-100 rounded-2xl flex items-center justify-center mx-auto mb-6">
            <BookOpen className="w-10 h-10 text-emerald-600" />
          </div>
          <h1 className="text-3xl font-bold text-stone-800 mb-2">TermoMaster</h1>
          <p className="text-stone-500 mb-8">Domina la termodinámica y los termofluidos paso a paso.</p>
          <button 
            onClick={handleLogin}
            className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-4 rounded-2xl transition-all shadow-lg shadow-emerald-200 flex items-center justify-center gap-3"
          >
            <img src="https://www.google.com/favicon.ico" className="w-5 h-5" alt="Google" />
            Iniciar con Google
          </button>
        </div>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <div className="min-h-screen bg-stone-50 text-stone-800 font-sans">
        {/* Header */}
        <header className="bg-white border-b border-stone-200 px-6 py-4 flex items-center justify-between sticky top-0 z-10">
          <div className="flex items-center gap-2 cursor-pointer" onClick={() => setView('topics')}>
            <div className="w-8 h-8 bg-emerald-600 rounded-lg flex items-center justify-center">
              <BookOpen className="w-5 h-5 text-white" />
            </div>
            <span className="font-bold text-xl tracking-tight">TermoMaster</span>
          </div>
          <div className="flex items-center gap-4">
            <div className="hidden sm:flex flex-col items-end">
              <span className="text-sm font-medium">{user.displayName}</span>
              <span className="text-xs text-stone-400">Estudiante</span>
            </div>
            <button onClick={handleLogout} className="p-2 hover:bg-stone-100 rounded-full transition-colors">
              <LogOut className="w-5 h-5 text-stone-400" />
            </button>
          </div>
        </header>

        <main className="max-w-4xl mx-auto p-6">
          {view === 'topics' && (
            <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
              <div className="text-center space-y-2">
                <h2 className="text-4xl font-bold text-stone-900">¿Qué quieres dominar hoy?</h2>
                <p className="text-stone-500">Selecciona una rama para comenzar tu camino al éxito.</p>
              </div>
              
              <div className="grid md:grid-cols-2 gap-6">
                <TopicCard 
                  title="Termodinámica" 
                  description="Leyes de la energía, entropía, ciclos de potencia y sustancias puras."
                  formula="PV = nRT | ΔU = Q - W"
                  icon={<Info className="w-6 h-6" />}
                  color="bg-orange-100 text-orange-700"
                  onClick={() => { setSelectedTopic('thermodynamics'); setView('levels'); }}
                />
                <TopicCard 
                  title="Termofluido" 
                  description="Mecánica de fluidos, estática, dinámica y transferencia de calor."
                  formula="P + ½ρv² + ρgh = C"
                  icon={<Loader2 className="w-6 h-6" />}
                  color="bg-blue-100 text-blue-700"
                  onClick={() => { setSelectedTopic('thermofluids'); setView('levels'); }}
                />
              </div>
            </div>
          )}

          {view === 'levels' && selectedTopic && (
            <div className="space-y-6 animate-in fade-in duration-500">
              <button 
                onClick={() => setView('topics')}
                className="flex items-center gap-2 text-stone-500 hover:text-stone-800 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" /> Volver a temas
              </button>
              
              <div className="flex items-center justify-between">
                <h2 className="text-3xl font-bold capitalize">{selectedTopic}</h2>
                <div className="flex items-center gap-2 bg-emerald-50 text-emerald-700 px-4 py-2 rounded-full text-sm font-semibold">
                  <Trophy className="w-4 h-4" />
                  {progress.filter(p => p.topic === selectedTopic && p.completed).length} / 15 Niveles
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-4">
                {Array.from({ length: 15 }, (_, i) => i + 1).map(lvl => {
                  const p = progress.find(item => item.topic === selectedTopic && item.level === lvl);
                  return (
                    <LevelButton 
                      key={lvl}
                      level={lvl}
                      percentage={p?.highestPercentage || 0}
                      completed={p?.completed || false}
                      onClick={() => startQuiz(selectedTopic, lvl)}
                    />
                  );
                })}
              </div>
            </div>
          )}

          {view === 'quiz' && (
            <div className="max-w-2xl mx-auto space-y-6 animate-in zoom-in-95 duration-300">
              {quizLoading ? (
                <div className="flex flex-col items-center justify-center py-20 space-y-4">
                  <Loader2 className="w-12 h-12 animate-spin text-emerald-600" />
                  <p className="text-stone-500 animate-pulse">El profesor está preparando tus ejercicios...</p>
                </div>
              ) : questions.length > 0 ? (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-stone-400 uppercase tracking-widest">
                      Nivel {selectedLevel} • Pregunta {currentQuestionIndex + 1}/{questions.length}
                    </span>
                    <button onClick={() => setView('levels')} className="text-stone-400 hover:text-stone-600">
                      <XCircle className="w-6 h-6" />
                    </button>
                  </div>

                  <div className="w-full bg-stone-200 h-2 rounded-full overflow-hidden">
                    <div 
                      className="bg-emerald-500 h-full transition-all duration-500" 
                      style={{ width: `${((currentQuestionIndex) / questions.length) * 100}%` }}
                    />
                  </div>

                  <div className="bg-white rounded-3xl p-8 shadow-sm border border-stone-100 space-y-6">
                    <div className="space-y-2">
                      <h3 className="text-xl font-medium leading-relaxed">
                        {questions[currentQuestionIndex].text}
                      </h3>
                      <p className="text-xs text-stone-400 italic">
                        Referencia: {questions[currentQuestionIndex].bookReference}
                      </p>
                    </div>

                    {questions[currentQuestionIndex].type === 'multiple-choice' ? (
                      <div className="grid gap-3">
                        {questions[currentQuestionIndex].options?.map((option, idx) => (
                          <button
                            key={idx}
                            disabled={isAnswered}
                            onClick={() => setUserAnswer(option)}
                            className={cn(
                              "w-full text-left p-4 rounded-2xl border-2 transition-all",
                              userAnswer === option 
                                ? "border-emerald-500 bg-emerald-50 text-emerald-700" 
                                : "border-stone-100 hover:border-stone-200 bg-stone-50",
                              isAnswered && option === questions[currentQuestionIndex].correctAnswer && "border-emerald-500 bg-emerald-50",
                              isAnswered && userAnswer === option && option !== questions[currentQuestionIndex].correctAnswer && "border-red-200 bg-red-50"
                            )}
                          >
                            {option}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <input 
                          type="text"
                          disabled={isAnswered}
                          placeholder="Escribe tu respuesta numérica..."
                          value={userAnswer}
                          onChange={(e) => setUserAnswer(e.target.value)}
                          className="w-full p-4 rounded-2xl border-2 border-stone-100 focus:border-emerald-500 outline-none transition-all"
                        />
                      </div>
                    )}

                    {!isAnswered ? (
                      <div className="flex gap-3">
                        <button
                          onClick={() => setShowExplanation(!showExplanation)}
                          className="flex-1 py-4 rounded-2xl border-2 border-stone-100 text-stone-500 font-semibold hover:bg-stone-50 transition-all flex items-center justify-center gap-2"
                        >
                          <HelpCircle className="w-5 h-5" />
                          {showExplanation ? "Ocultar Ayuda" : "Ver Explicación"}
                        </button>
                        <button
                          disabled={!userAnswer}
                          onClick={submitAnswer}
                          className="flex-1 py-4 rounded-2xl bg-emerald-600 text-white font-semibold hover:bg-emerald-700 disabled:opacity-50 transition-all shadow-lg shadow-emerald-100"
                        >
                          Enviar Respuesta
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <div className={cn(
                          "p-4 rounded-2xl flex items-center gap-3",
                          isCorrect ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"
                        )}>
                          {isCorrect ? <CheckCircle2 className="w-6 h-6" /> : <XCircle className="w-6 h-6" />}
                          <span className="font-bold">{isCorrect ? "¡Correcto!" : "Incorrecto"}</span>
                        </div>
                        
                        <div className="bg-stone-50 rounded-2xl p-6 border border-stone-100">
                          <h4 className="font-bold mb-2 flex items-center gap-2">
                            <Info className="w-4 h-4" /> Desarrollo y Explicación
                          </h4>
                          <div className="text-sm text-stone-600 prose prose-stone max-w-none">
                            <ReactMarkdown>{questions[currentQuestionIndex].explanation}</ReactMarkdown>
                          </div>
                        </div>

                        <button
                          onClick={nextQuestion}
                          className="w-full py-4 rounded-2xl bg-stone-900 text-white font-semibold hover:bg-stone-800 transition-all flex items-center justify-center gap-2"
                        >
                          {currentQuestionIndex === questions.length - 1 ? "Finalizar" : "Siguiente Pregunta"}
                          <ChevronRight className="w-5 h-5" />
                        </button>
                      </div>
                    )}

                    {showExplanation && !isAnswered && (
                      <div className="bg-amber-50 rounded-2xl p-6 border border-amber-100 animate-in slide-in-from-top-2">
                        <h4 className="font-bold text-amber-800 mb-2">Pista del Profesor</h4>
                        <div className="text-sm text-amber-700 prose prose-amber max-w-none">
                          <ReactMarkdown>{questions[currentQuestionIndex].explanation}</ReactMarkdown>
                        </div>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="text-center py-20">
                  <p className="text-red-500">No se pudieron cargar las preguntas. Intenta de nuevo.</p>
                  <button onClick={() => setView('levels')} className="mt-4 text-emerald-600 font-bold">Volver</button>
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    </ErrorBoundary>
  );
}

function TopicCard({ title, description, formula, icon, color, onClick }: any) {
  return (
    <button 
      onClick={onClick}
      className="group bg-white rounded-[2rem] shadow-sm border border-stone-100 text-left hover:shadow-xl hover:-translate-y-1 transition-all duration-300 overflow-hidden flex flex-col"
    >
      <div className="h-32 w-full relative bg-stone-50 border-b border-stone-100 flex items-center justify-center overflow-hidden">
        {/* Technical grid overlay */}
        <div className="absolute inset-0 opacity-[0.03] pointer-events-none" 
             style={{ backgroundImage: 'linear-gradient(#000 1px, transparent 1px), linear-gradient(90deg, #000 1px, transparent 1px)', backgroundSize: '20px 20px' }}></div>
        
        {/* Formula Display Area */}
        <div className="relative z-10 font-mono text-stone-400 text-lg opacity-60 group-hover:opacity-100 transition-opacity duration-300 select-none italic">
          {formula}
        </div>

        {/* Decorative elements */}
        <div className="absolute top-2 left-2 w-2 h-2 border-t border-l border-stone-200"></div>
        <div className="absolute bottom-2 right-2 w-2 h-2 border-b border-r border-stone-200"></div>
      </div>

      <div className="p-8 flex-1 flex flex-col">
        <div className={cn("w-12 h-12 rounded-xl flex items-center justify-center mb-4 transition-transform group-hover:scale-110", color)}>
          {icon}
        </div>
        <h3 className="text-2xl font-bold mb-2">{title}</h3>
        <p className="text-stone-500 text-sm leading-relaxed mb-6 flex-1">{description}</p>
        <div className="flex items-center text-emerald-600 font-bold text-sm gap-1">
          Comenzar aprendizaje <ChevronRight className="w-4 h-4" />
        </div>
      </div>
    </button>
  );
}

function LevelButton({ level, percentage, completed, onClick }: any) {
  return (
    <button 
      onClick={onClick}
      className={cn(
        "relative aspect-square rounded-3xl flex flex-col items-center justify-center transition-all border-2",
        completed 
          ? "bg-emerald-100 border-emerald-200 text-emerald-700" 
          : percentage > 0 
            ? "bg-amber-50 border-amber-100 text-amber-700" 
            : "bg-white border-stone-100 text-stone-400 hover:border-stone-200"
      )}
    >
      <span className="text-2xl font-bold">{level}</span>
      {percentage > 0 && (
        <span className="text-[10px] font-bold mt-1 uppercase tracking-tighter">
          {Math.round(percentage)}%
        </span>
      )}
      {completed && (
        <div className="absolute -top-2 -right-2 bg-emerald-500 text-white p-1 rounded-full shadow-lg">
          <CheckCircle2 className="w-4 h-4" />
        </div>
      )}
    </button>
  );
}
