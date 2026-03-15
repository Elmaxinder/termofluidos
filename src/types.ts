export type Topic = 'thermodynamics' | 'thermofluids';

export interface Question {
  id: string;
  text: string;
  type: 'multiple-choice' | 'numeric';
  options?: string[];
  correctAnswer: string | number;
  explanation: string;
  bookReference: string;
}

export interface UserProgress {
  id?: string;
  uid: string;
  topic: Topic;
  level: number;
  highestPercentage: number;
  completed: boolean;
}
