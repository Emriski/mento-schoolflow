-- Require score values to be explicitly supplied; zero remains a valid score when deliberately entered.
alter table public.student_results alter column ca_score drop default;
alter table public.student_results alter column exam_score drop default;
