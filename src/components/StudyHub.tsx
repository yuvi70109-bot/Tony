import React, { useState } from 'react';
import Markdown from 'react-markdown';
import {
  BookMarked,
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  ExternalLink,
  HelpCircle,
  Loader2,
  Plus,
  Send,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  CameraVisionMode,
  GroundingSource,
  StockLanguage,
  StudyNote,
  StudyQuiz,
} from '../types/stock';
import {
  generateStudyNotes,
  generateStudyQuiz,
  sendStockChat,
} from '../services/api';

const SUBJECTS = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'History & Polity',
  'Geography',
  'Computer Science',
  'English',
];

type StudyTab = 'doubt' | 'quiz' | 'revision' | 'notes';

interface StudyHubProps {
  language: StockLanguage;
  notes: StudyNote[];
  onSaveNote: (title: string, content: string, subject: string) => void;
  onDeleteNote: (id: string) => void;
  onOpenCameraMode: (mode: CameraVisionMode) => void;
  onNotify: (msg: string) => void;
}

export function StudyHub({
  language,
  notes,
  onSaveNote,
  onDeleteNote,
  onOpenCameraMode,
  onNotify,
}: StudyHubProps) {
  const [activeTab, setActiveTab] = useState<StudyTab>('doubt');
  const [subject, setSubject] = useState('Physics');

  // Doubt solver state
  const [doubtInput, setDoubtInput] = useState('');
  const [doubtLoading, setDoubtLoading] = useState(false);
  const [doubtAnswer, setDoubtAnswer] = useState('');
  const [doubtSources, setDoubtSources] = useState<GroundingSource[]>([]);

  // Quiz state
  const [quizTopic, setQuizTopic] = useState("Newton's Laws of Motion");
  const [quizDifficulty, setQuizDifficulty] = useState('Medium');
  const [quizLoading, setQuizLoading] = useState(false);
  const [quizData, setQuizData] = useState<StudyQuiz | null>(null);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>(
    {}
  );
  const [quizSubmitted, setQuizSubmitted] = useState(false);

  // Revision sheet state
  const [revisionTopic, setRevisionTopic] = useState('Quadratic Equations');
  const [revisionLoading, setRevisionLoading] = useState(false);
  const [revisionSheet, setRevisionSheet] = useState('');
  const [revisionSources, setRevisionSources] = useState<GroundingSource[]>([]);

  // Manual note state
  const [newNoteTitle, setNewNoteTitle] = useState('');
  const [newNoteBody, setNewNoteBody] = useState('');
  const [copiedNoteId, setCopiedNoteId] = useState<string | null>(null);

  const handleSolveDoubt = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!doubtInput.trim() || doubtLoading) return;
    setDoubtLoading(true);
    setDoubtAnswer('');
    setDoubtSources([]);

    try {
      const res = await sendStockChat({
        message: `Subject: ${subject}\nStudent Doubt: ${doubtInput.trim()}\nExplain step-by-step clearly with formulas, examples, and a quick takeaway.`,
        history: [],
        persona: 'study',
        language,
      });
      setDoubtAnswer(res.reply);
      setDoubtSources(res.sources);
    } catch (err) {
      setDoubtAnswer(
        err instanceof Error ? err.message : 'Could not solve doubt right now.'
      );
    } finally {
      setDoubtLoading(false);
    }
  };

  const handleGenerateQuiz = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!quizTopic.trim() || quizLoading) return;
    setQuizLoading(true);
    setQuizData(null);
    setSelectedAnswers({});
    setQuizSubmitted(false);

    try {
      const data = await generateStudyQuiz({
        subject,
        topic: quizTopic.trim(),
        difficulty: quizDifficulty,
        count: 5,
        language,
      });
      setQuizData(data);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not generate practice quiz.'
      );
    } finally {
      setQuizLoading(false);
    }
  };

  const handleGenerateRevision = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!revisionTopic.trim() || revisionLoading) return;
    setRevisionLoading(true);
    setRevisionSheet('');
    setRevisionSources([]);

    try {
      const res = await generateStudyNotes({
        subject,
        topic: revisionTopic.trim(),
        language,
      });
      setRevisionSheet(res.notes);
      setRevisionSources(res.sources);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not generate revision sheet.'
      );
    } finally {
      setRevisionLoading(false);
    }
  };

  const handleAddManualNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNoteTitle.trim() && !newNoteBody.trim()) return;
    onSaveNote(
      newNoteTitle.trim() || `${subject} Note`,
      newNoteBody.trim(),
      subject
    );
    setNewNoteTitle('');
    setNewNoteBody('');
  };

  const handleCopyNote = async (note: StudyNote) => {
    try {
      await navigator.clipboard.writeText(`${note.title}\n\n${note.content}`);
      setCopiedNoteId(note.id);
      setTimeout(() => setCopiedNoteId(null), 1500);
    } catch {
      onNotify('Copy unavailable.');
    }
  };

  const quizScore = quizData
    ? quizData.questions.reduce(
        (acc, q, idx) => (selectedAnswers[idx] === q.correctIndex ? acc + 1 : acc),
        0
      )
    : 0;

  return (
    <div className="flex flex-col h-full min-h-0 overflow-y-auto px-4 sm:px-6 py-5">
      <div className="max-w-3xl mx-auto w-full space-y-6">
        {/* Study Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-xl text-slate-900 dark:text-white">
              Tony Study Hub
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              NCERT · CBSE · Competitive Exams · Coding · Step-by-Step Tutor
            </p>
          </div>

          <button
            type="button"
            onClick={() => onOpenCameraMode('solve_study')}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#FF6900] hover:bg-[#e55e00] text-white text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <Camera className="w-4 h-4" />
            Scan Question with Camera
          </button>
        </div>

        {/* Subject Filter Buttons */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {SUBJECTS.map((subj) => (
            <button
              key={subj}
              type="button"
              onClick={() => setSubject(subj)}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
                subject === subj
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                  : 'bg-white dark:bg-[#131926] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              {subj}
            </button>
          ))}
        </div>

        {/* Study Tool Segmented Tabs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/90">
          {[
            { id: 'doubt' as StudyTab, label: 'Doubt Solver', icon: HelpCircle },
            { id: 'quiz' as StudyTab, label: 'Practice Quiz', icon: ClipboardList },
            { id: 'revision' as StudyTab, label: 'Revision Sheet', icon: BookOpen },
            {
              id: 'notes' as StudyTab,
              label: `My Notes (${notes.length})`,
              icon: BookMarked,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === tab.id
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: DOUBT SOLVER */}
        {activeTab === 'doubt' && (
          <div className="space-y-4">
            <form
              onSubmit={handleSolveDoubt}
              className="rounded-3xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <label
                  htmlFor="study-doubt-input"
                  className="text-sm font-medium text-slate-900 dark:text-white"
                >
                  Ask any {subject} question or concept
                </label>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Step-by-step explanation
                </span>
              </div>

              <textarea
                id="study-doubt-input"
                rows={3}
                value={doubtInput}
                onChange={(e) => setDoubtInput(e.target.value)}
                placeholder={`Example: Explain ${subject === 'Physics' ? "Ohm's Law with a solved numerical" : subject === 'Mathematics' ? 'how to solve quadratic equations by completing the square' : 'the main chapters and key concepts to focus on'}...`}
                className="w-full rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 p-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-[#FF6900]"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => onOpenCameraMode('solve_study')}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 inline-flex items-center gap-1.5"
                >
                  <Camera className="w-4 h-4 text-[#FF6900]" />
                  Snap Notebook Photo
                </button>

                <button
                  type="submit"
                  disabled={doubtLoading || !doubtInput.trim()}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-[#FF6900] hover:bg-[#e55e00] disabled:opacity-45 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors"
                >
                  {doubtLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  Solve Doubt
                </button>
              </div>
            </form>

            {doubtAnswer && (
              <div className="rounded-3xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                      Step-by-Step Solution
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {subject} · Tony Study Tutor
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onSaveNote(
                        doubtInput.slice(0, 60) || `${subject} Doubt`,
                        doubtAnswer,
                        subject
                      )
                    }
                    className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <BookMarked className="w-3.5 h-3.5" />
                    Save to Notes
                  </button>
                </div>

                <div className="stock-prose text-slate-800 dark:text-slate-200">
                  <Markdown>{doubtAnswer}</Markdown>
                </div>

                {doubtSources.length > 0 && (
                  <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    {doubtSources.map((s, i) => (
                      <a
                        key={i}
                        href={s.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline max-w-[220px] truncate"
                      >
                        <span className="truncate">{s.title}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: PRACTICE QUIZ */}
        {activeTab === 'quiz' && (
          <div className="space-y-5">
            <form
              onSubmit={handleGenerateQuiz}
              className="rounded-3xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 p-5 space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-8">
                  <label
                    htmlFor="quiz-topic"
                    className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5"
                  >
                    Chapter or Topic ({subject})
                  </label>
                  <input
                    id="quiz-topic"
                    type="text"
                    value={quizTopic}
                    onChange={(e) => setQuizTopic(e.target.value)}
                    placeholder="e.g. Periodic Table, Trigonometry, Indian Constitution"
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#FF6900]"
                  />
                </div>

                <div className="sm:col-span-4">
                  <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                    Difficulty
                  </label>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                    {['Easy', 'Medium', 'Hard'].map((diff) => (
                      <button
                        key={diff}
                        type="button"
                        onClick={() => setQuizDifficulty(diff)}
                        className={`min-h-[34px] text-xs font-medium rounded-lg transition-colors ${
                          quizDifficulty === diff
                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {diff}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={quizLoading || !quizTopic.trim()}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#FF6900] hover:bg-[#e55e00] disabled:opacity-45 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors"
              >
                {quizLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ClipboardList className="w-4 h-4" />
                )}
                Generate 5-Question Quiz
              </button>
            </form>

            {quizData && (
              <div className="space-y-4">
                <div className="flex items-center justify-between px-1">
                  <div>
                    <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                      {quizData.quizTitle}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {subject} · {quizDifficulty} · {quizData.questions.length}{' '}
                      Questions
                    </p>
                  </div>
                  {quizSubmitted && (
                    <div className="font-mono text-sm font-semibold tabular-nums text-[#FF6900]">
                      Score: {quizScore} / {quizData.questions.length}
                    </div>
                  )}
                </div>

                {quizData.questions.map((q, qIdx) => {
                  const chosen = selectedAnswers[qIdx];
                  return (
                    <div
                      key={qIdx}
                      className="rounded-2xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 p-5 space-y-3"
                    >
                      <p className="text-sm sm:text-[15px] font-medium text-slate-900 dark:text-white leading-snug">
                        <span className="font-mono text-slate-400 mr-2 tabular-nums">
                          0{qIdx + 1}.
                        </span>
                        {q.question}
                      </p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {q.options.map((opt, oIdx) => {
                          const isSelected = chosen === oIdx;
                          const isCorrect = oIdx === q.correctIndex;
                          let style =
                            'bg-slate-50 dark:bg-slate-900/60 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-slate-400';
                          if (quizSubmitted) {
                            if (isCorrect) {
                              style =
                                'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-800 dark:text-emerald-200';
                            } else if (isSelected && !isCorrect) {
                              style =
                                'bg-red-50 dark:bg-red-950/40 border-red-400 text-red-700 dark:text-red-300';
                            }
                          } else if (isSelected) {
                            style =
                              'bg-[#FF6900]/10 border-[#FF6900] text-slate-900 dark:text-white';
                          }

                          return (
                            <button
                              key={oIdx}
                              type="button"
                              disabled={quizSubmitted}
                              onClick={() =>
                                setSelectedAnswers((prev) => ({
                                  ...prev,
                                  [qIdx]: oIdx,
                                }))
                              }
                              className={`min-h-[44px] text-left px-3.5 py-2.5 rounded-xl border text-sm transition-colors flex items-center justify-between gap-2 ${style}`}
                            >
                              <span>{opt}</span>
                              {quizSubmitted && isCorrect && (
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                              )}
                              {quizSubmitted && isSelected && !isCorrect && (
                                <XCircle className="w-4 h-4 text-red-500 shrink-0" />
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {quizSubmitted && (
                        <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                          <span className="font-medium text-slate-900 dark:text-white">
                            Explanation:{' '}
                          </span>
                          {q.explanation}
                        </div>
                      )}
                    </div>
                  );
                })}

                {!quizSubmitted && (
                  <button
                    type="button"
                    disabled={
                      Object.keys(selectedAnswers).length <
                      quizData.questions.length
                    }
                    onClick={() => setQuizSubmitted(true)}
                    className="w-full min-h-[48px] rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 disabled:opacity-40 text-sm font-medium transition-opacity"
                  >
                    Check Answers ({Object.keys(selectedAnswers).length}/
                    {quizData.questions.length} answered)
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: REVISION SHEET */}
        {activeTab === 'revision' && (
          <div className="space-y-4">
            <form
              onSubmit={handleGenerateRevision}
              className="rounded-3xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 p-5 flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
            >
              <div className="flex-1">
                <label
                  htmlFor="revision-topic"
                  className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5"
                >
                  Topic for Quick Revision & Formulas ({subject})
                </label>
                <input
                  id="revision-topic"
                  type="text"
                  value={revisionTopic}
                  onChange={(e) => setRevisionTopic(e.target.value)}
                  placeholder="e.g. Thermodynamics, French Revolution, Python Data Structures"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#FF6900]"
                />
              </div>

              <button
                type="submit"
                disabled={revisionLoading || !revisionTopic.trim()}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#FF6900] hover:bg-[#e55e00] disabled:opacity-45 text-white text-sm font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
              >
                {revisionLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <BookOpen className="w-4 h-4" />
                )}
                Create Sheet
              </button>
            </form>

            {revisionSheet && (
              <div className="rounded-3xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                      {revisionTopic}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {subject} · Revision Sheet
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onSaveNote(
                        `${revisionTopic} — Revision`,
                        revisionSheet,
                        subject
                      )
                    }
                    className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <BookMarked className="w-3.5 h-3.5" />
                    Save to Notes
                  </button>
                </div>

                <div className="stock-prose text-slate-800 dark:text-slate-200">
                  <Markdown>{revisionSheet}</Markdown>
                </div>

                {revisionSources.length > 0 && (
                  <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    {revisionSources.map((s, i) => (
                      <a
                        key={i}
                        href={s.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline max-w-[220px] truncate"
                      >
                        <span className="truncate">{s.title}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: SAVED STUDY NOTES */}
        {activeTab === 'notes' && (
          <div className="space-y-5">
            <form
              onSubmit={handleAddManualNote}
              className="rounded-3xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 p-5 space-y-3"
            >
              <input
                type="text"
                value={newNoteTitle}
                onChange={(e) => setNewNoteTitle(e.target.value)}
                placeholder="Note title (e.g. Organic Chemistry Named Reactions)"
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#FF6900]"
              />
              <textarea
                rows={3}
                value={newNoteBody}
                onChange={(e) => setNewNoteBody(e.target.value)}
                placeholder="Write formulas, dates, or reminders..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#FF6900]"
              />
              <button
                type="submit"
                disabled={!newNoteTitle.trim() && !newNoteBody.trim()}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 disabled:opacity-40 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                Save Note to {subject}
              </button>
            </form>

            {notes.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 text-center py-8">
                No study notes saved yet. Ask Tony to save any topic or add
                one above.
              </p>
            ) : (
              <div className="space-y-3">
                {notes.map((note) => (
                  <div
                    key={note.id}
                    className="rounded-2xl bg-white dark:bg-[#131926] border border-slate-200/80 dark:border-slate-800 p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h4 className="font-display font-semibold text-base text-slate-900 dark:text-white truncate">
                          {note.title}
                        </h4>
                        <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                          <span>{note.subject}</span>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">
                            {new Date(note.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleCopyNote(note)}
                          aria-label="Copy note"
                          className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          {copiedNoteId === note.id ? (
                            <Check className="w-4 h-4 text-[#FF6900]" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteNote(note.id)}
                          aria-label="Delete note"
                          className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <div className="stock-prose text-sm text-slate-700 dark:text-slate-300 max-h-52 overflow-y-auto">
                      <Markdown>{note.content}</Markdown>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
