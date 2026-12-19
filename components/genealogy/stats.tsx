'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { memberName, type Member } from '@/lib/family';
import {
  computeFamilyStats,
  type AgedMember,
  type CountRow,
  type FamilyStats,
} from '@/lib/genealogy/family-stats';
import { vietnamToday } from '@/lib/lunar';
import { branchOptions, Choice } from './common';
import { useFamily } from './provider';

const percent = (value: number, total: number) =>
  (total ? (value / total) * 100 : 0).toLocaleString('vi-VN', { maximumFractionDigits: 1 });

function Tile({ label, value, detail }: { label: string; value: number | string; detail?: string }) {
  return (
    <div className="stats-tile">
      <dt>{label}</dt>
      <dd>
        {value}
        {detail && <small>{detail}</small>}
      </dd>
    </div>
  );
}

function GenerationChart({ stats }: { stats: FamilyStats }) {
  const max = Math.max(...stats.generations.map((row) => row.total), 1);
  return (
    <section className="stats-card stats-card-wide">
      <div className="stats-card-heading">
        <h2>Số người theo từng đời</h2>
        <ul className="stats-legend">
          <li><i className="is-male" />Nam</li>
          <li><i className="is-female" />Nữ</li>
          {stats.unknownGender > 0 && <li><i />Chưa rõ</li>}
        </ul>
      </div>
      <p className="stats-hint">Bấm vào một đời để xem trên cây gia phả.</p>
      <ul className="stats-bars">
        {stats.generations.map((row) => (
          <li key={row.generation}>
            <Link
              href={`/family-tree?generation=${row.generation}`}
              title={`Đời ${row.generation}: ${row.male} nam, ${row.female} nữ${row.unknown ? `, ${row.unknown} chưa rõ` : ''}`}
              aria-label={`Đời ${row.generation}: ${row.total} người, ${row.male} nam, ${row.female} nữ. Xem trên cây`}
            >
              <span className="stats-bar-label">Đời {row.generation}</span>
              <span className="stats-bar-track">
                <span className="stats-bar-fill" style={{ width: `${(row.total / max) * 100}%` }}>
                  {row.male > 0 && <i className="is-male" style={{ flexGrow: row.male }} />}
                  {row.female > 0 && <i className="is-female" style={{ flexGrow: row.female }} />}
                  {row.unknown > 0 && <i style={{ flexGrow: row.unknown }} />}
                </span>
              </span>
              <span className="stats-bar-value">
                {row.total}
                <small>{row.male} nam, {row.female} nữ</small>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ColumnChart({ title, hint, rows }: { title: string; hint: string; rows: CountRow[] }) {
  const max = Math.max(...rows.map((row) => row.count), 1);
  return (
    <section className="stats-card">
      <h2>{title}</h2>
      <p className="stats-hint">{hint}</p>
      {rows.some((row) => row.count) ? (
        <ul className={`stats-columns ${rows.length > 12 ? 'is-dense' : ''}`}>
          {rows.map((row) => (
            <li key={row.key} title={`${row.label}: ${row.count} người`}>
              <span className="stats-column-value">{row.count || ''}</span>
              <i style={{ height: `${(row.count / max) * 120}px` }} />
              <span className="stats-column-label">
                {row.label}
                {!row.count && <span className="sr-only">: 0 người</span>}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Chưa có năm sinh để thống kê.</p>
      )}
    </section>
  );
}

function AgedRow({ label, value }: { label: string; value: AgedMember | null }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {value ? (
          <>
            <Link href={`/members/${value.person.id}`}>{memberName(value.person)}</Link>, {value.age} tuổi
          </>
        ) : (
          'Chưa đủ dữ liệu'
        )}
      </dd>
    </div>
  );
}

function PeopleList({ people }: { people: Member[] }) {
  return (
    <ul className="stats-people">
      {people.map((person) => (
        <li key={person.id}>
          <Link href={`/members/${person.id}`}>{memberName(person)}</Link>
          <small>Đời {person.generation}</small>
        </li>
      ))}
    </ul>
  );
}

export function StatsPage() {
  const { members } = useFamily();
  const [branch, setBranch] = useState('all');
  const branches = useMemo(() => new Set(members.map((person) => String(person.branch))), [members]);
  const stats = useMemo(
    () =>
      computeFamilyStats(
        branch === 'all' ? members : members.filter((person) => person.branch === Number(branch)),
        members,
        vietnamToday().getFullYear(),
      ),
    [branch, members],
  );
  const { lifespan } = stats;

  return (
    <section className="members-tab">
      <div className="container page-space">
        <div className="page-heading">
          <div>
            <div className="eyebrow">DÒNG HỌ QUA CON SỐ</div>
            <h1>Thống kê gia phả</h1>
            <p>Số liệu tính trực tiếp từ các hồ sơ đang có.</p>
          </div>
          <Choice
            label="Lọc thống kê theo chi"
            value={branch}
            onChange={setBranch}
            options={branchOptions.filter((option) => option.value === 'all' || branches.has(option.value))}
          />
        </div>
        <dl className="stats-tiles">
          <Tile label="Tổng số người" value={stats.total} detail={`${stats.generations.length} đời`} />
          <Tile label="Nam" value={stats.male} detail={`${percent(stats.male, stats.total)}%`} />
          <Tile label="Nữ" value={stats.female} detail={`${percent(stats.female, stats.total)}%`} />
          <Tile label="Người trong họ" value={stats.clan} />
          <Tile label="Con dâu" value={stats.daughtersInLaw} />
          <Tile label="Con rể" value={stats.sonsInLaw} />
          <Tile label="Đã mất" value={stats.deceased} detail={stats.unknownLife ? `${stats.unknownLife} người chưa rõ` : undefined} />
          <Tile label="Số con trung bình" value={stats.averageChildren?.toLocaleString('vi-VN') ?? '–'} detail={`${stats.parentsCount} gia đình`} />
        </dl>
        <div className="stats-grid">
          <GenerationChart stats={stats} />
          <ColumnChart
            title="Năm sinh theo thập niên"
            hint={`${stats.withBirthYear} trên ${stats.total} người có năm sinh.`}
            rows={stats.birthDecades}
          />
          <ColumnChart
            title="Con giáp"
            hint="Tính theo năm sinh. Người sinh trước Tết có thể thuộc con giáp liền trước."
            rows={stats.zodiac}
          />
          <section className="stats-card">
            <h2>Tuổi thọ</h2>
            <p className="stats-hint">
              {lifespan.counted
                ? `Tính từ ${lifespan.counted} người có đủ năm sinh và năm mất${lifespan.counted < 10 ? ', nên chỉ để tham khảo' : ''}.`
                : 'Cần có đủ năm sinh và năm mất để tính.'}
            </p>
            <dl className="stats-facts">
              <div>
                <dt>Trung bình</dt>
                <dd>{lifespan.average === null ? 'Chưa đủ dữ liệu' : `${lifespan.average.toLocaleString('vi-VN')} tuổi`}</dd>
              </div>
              <AgedRow label="Thọ nhất" value={lifespan.longest} />
              <AgedRow label="Cao tuổi nhất còn sống" value={lifespan.oldestLiving} />
            </dl>
          </section>
          <section className="stats-card">
            <h2>Gia đình đông con nhất</h2>
            <ol className="stats-families">
              {stats.largestFamilies.map(({ person, children }) => (
                <li key={person.id}>
                  <Link href={`/members/${person.id}`}>{memberName(person)}</Link>
                  <span>Đời {person.generation}</span>
                  <b>{children} con</b>
                </li>
              ))}
            </ol>
          </section>
          <section className="stats-card stats-card-wide">
            <h2>Mức độ đầy đủ của hồ sơ</h2>
            <p className="stats-hint">Mở từng mục để xem những người cần bổ sung.</p>
            <div className="stats-missing">
              {stats.missing.filter((field) => field.total > 0).map((field) => {
                const done = field.total - field.people.length;
                const summary = (
                  <>
                    <span className="stats-bar-label">{field.label}</span>
                    <span className="stats-bar-track">
                      <span className="stats-meter" style={{ width: `${(done / field.total) * 100}%` }} />
                    </span>
                    <span className="stats-bar-value">
                      {done}/{field.total}
                      <small>{field.people.length ? `thiếu ${field.people.length}` : 'đã đủ'}</small>
                    </span>
                  </>
                );
                return field.people.length ? (
                  <details key={field.key}>
                    <summary>{summary}</summary>
                    <PeopleList people={field.people} />
                  </details>
                ) : (
                  <div className="stats-missing-done" key={field.key}>{summary}</div>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </section>
  );
}
