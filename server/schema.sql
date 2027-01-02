-- Chạy mỗi lần khởi động, nên mọi lệnh phải chạy lại được nhiều lần.

-- Mỗi bản ghi nghiệp vụ (nhân sự, công việc, kết quả chấm…) là một dòng JSON, đúng hình dạng frontend đang dùng.
create table if not exists records (
  collection text not null,
  id         text not null,
  data       jsonb not null,
  version    integer not null default 1,
  seq        bigint generated always as identity,
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (collection, id)
);

create table if not exists accounts (
  person_id     text primary key,
  username      text not null unique,
  password_hash text not null
);

-- đang dùng mật khẩu tạm, phải đổi mới dùng được hệ thống
alter table accounts add column if not exists must_change boolean not null default false;

create table if not exists sessions (
  token_hash text primary key,
  person_id  text not null references accounts on delete cascade,
  expires_at timestamptz not null
);

create table if not exists activity (
  id      bigint generated always as identity primary key,
  at      timestamptz not null default now(),
  user_id text,
  text    text not null,
  link    text,
  op      text unique -- mã thao tác do giao diện sinh, để gửi lại khi mất phản hồi không bị ghi hai lần
);

-- từng trường trước và sau khi đổi, để đối chiếu trong nhật ký
alter table activity add column if not exists changes jsonb;

-- tên người làm, chỉ ghi khi người đó bị xóa khỏi danh sách nhân sự
alter table activity add column if not exists user_name text;

-- việc thật sự đã đổi, máy chủ ghi cạnh câu do giao diện gửi lên (factsOf ở lib/records.js)
alter table activity add column if not exists facts jsonb;

create table if not exists files (
  id          text primary key,
  name        text not null,
  type        text not null,
  data        bytea not null,
  uploaded_by text,
  created_at  timestamptz not null default now()
);
