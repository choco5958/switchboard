import { useRef, useState, type ReactNode } from 'react'
import type { Approval, LogEvent, Question, TermInfo } from '../../../shared/types'
import { Icon, ICON_NAMES, ICON_PX, type IconSize } from '../Icons'
import { ApprovalItem, LogLines, Toast, TrustAsk } from '../parts'
import { QuestionCard } from '../QuestionCard'
import type { RowState } from '../sessions'
import {
  Badge,
  Button,
  Card,
  Chip,
  Choices,
  Confirm,
  Dialog,
  EmptyState,
  Field,
  Fold,
  IconButton,
  Input,
  Menu,
  MenuItem,
  MenuSeparator,
  MenuTitle,
  More,
  Notice,
  Page,
  Picker,
  Segmented,
  SettingGroup,
  SettingRow,
  Switch,
  TextArea,
  type BadgeFill,
  type ButtonSize,
  type ButtonVariant,
  type Tone,
} from '../ui'

// The catalog of the design system: every token, every shared part (ui.tsx) in each variant and
// state, and the screen parts built from them, with sample data. Look here first after a change to
// a theme or a part. Nothing here reaches the bridge; the buttons that open a menu or a dialog do,
// the rest do nothing. For whoever works on the app, so its words stay in Korean.

const NOW = Date.now()
const noop = () => undefined

const QUESTION: Question = {
  id: 0,
  session_id: 'sample',
  project: 'shop',
  task_title: '결제 화면',
  question: '결제 실패를 어디에 기록할까요?',
  body: '지금은 화면에만 보이고 남지 않습니다.',
  options: '[{"key":"a","label":"서버 로그","note":"바로 넣을 수 있습니다."},{"key":"b","label":"데이터베이스","note":"나중에 찾기 쉽지만 표를 하나 더 만듭니다."}]',
  recommend: 'a',
  reason: '지금은 하루에 몇 건이라 로그로 충분합니다.',
  status: 'pending',
  choice: null,
  memo: null,
  created_at: NOW - 5 * 60_000,
  answered_at: null,
  delivered: 0,
  turn_id: '',
}

const APPROVAL: Approval = {
  id: 0,
  session_id: 'sample',
  project: 'shop',
  tool: 'Bash',
  summary: 'npm run build && npm test',
  cwd: '~/projects/shop',
  reason: '빌드와 시험',
  status: 'pending',
  via: 'mod',
  created_at: NOW - 60_000,
  answered_at: null,
}

const TERM: TermInfo = { id: 'sample', title: 'shop', project: 'shop', cwd: '~/projects/shop', claude: true, alive: true, exitCode: null }

const EVENTS: LogEvent[] = [
  { id: 1, ts: NOW - 300_000, session_id: 'sample', project: 'shop', task_title: '결제 화면', kind: '작업', text: '결제 실패 화면을 만듦' },
  { id: 2, ts: NOW - 240_000, session_id: 'sample', project: 'shop', task_title: '결제 화면', kind: '결정 대기', text: '결제 실패를 어디에 기록할까요?' },
  { id: 3, ts: NOW - 180_000, session_id: 'sample', project: 'shop', task_title: '결제 화면', kind: '답함', text: '서버 로그' },
]

const COLORS = ['bg', 'panel', 'panel-2', 'line', 'line-strong', 'text', 'quiet', 'accent', 'accent-soft', 'good', 'warn', 'bad', 'on-accent', 'on-good', 'on-warn', 'focus']
const LAMPS = ['lamp-ask', 'lamp-work', 'lamp-done', 'lamp-bad', 'lamp-rest']
const TYPE = [
  ['--fs-hero', '홈의 물음'],
  ['--fs-xl', '화면 제목'],
  ['--fs-lg', '묶음 제목'],
  ['--fs-md', '본문'],
  ['--fs-sm', '보조 글'],
  ['--fs-xs', '배지와 단축키'],
]
const SPACE = [1, 2, 3, 4, 5, 6, 8, 10].map(n => `--sp-${n}`)
const RADII = ['--r-sm', '--r-md', '--r-lg', '--r-pill']
const SHADOWS = ['--shadow-pop', '--shadow-modal']
const TONES: Tone[] = ['neutral', 'accent', 'good', 'warn', 'bad']
const FILLS: BadgeFill[] = ['outline', 'soft', 'solid']
const VARIANTS: ButtonVariant[] = ['default', 'primary', 'danger', 'ghost', 'link']
const SIZES: ButtonSize[] = ['lg', 'md', 'sm']
const STATES: { state: RowState; word: string }[] = [
  { state: 'question', word: '답할 것' },
  { state: 'working', word: '일하는 중' },
  { state: 'done', word: '끝남' },
  { state: 'stalled', word: '멈춤' },
  { state: 'idle', word: '쉬는 중' },
]

function Part({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="gallery-part">
      <h2>{title}</h2>
      {note && <p className="quiet small">{note}</p>}
      {children}
    </section>
  )
}

const Row = ({ children }: { children: ReactNode }) => <div className="gallery-row">{children}</div>

function Token({ name, style }: { name: string; style: React.CSSProperties }) {
  return (
    <span className="gallery-token">
      <i style={style} />
      <code>{name}</code>
    </span>
  )
}

export function GalleryPage() {
  const [segment, setSegment] = useState<'a' | 'b' | 'c'>('a')
  const [choice, setChoice] = useState<'a' | 'b'>('a')
  const [on, setOn] = useState(true)
  const [menu, setMenu] = useState(false)
  const [dialog, setDialog] = useState<'plain' | 'ask' | null>(null)
  const menuBox = useRef<HTMLSpanElement>(null)

  return (
    <Page title="부품 갤러리" lead="디자인 시스템의 색과 크기, 모든 부품과 상태를 한 화면에서 봅니다. 규칙은 DESIGN_SYSTEM.md에 있습니다." wide>
      <div className="gallery">
        <Part title="색" note="색은 상태를 말할 때만 씁니다. 버튼과 목록과 틀은 무채색입니다.">
          <div className="gallery-tokens">
            {COLORS.map(name => (
              <Token key={name} name={name} style={{ background: `var(--${name})` }} />
            ))}
          </div>
          <div className="gallery-tokens">
            {LAMPS.map(name => (
              <Token key={name} name={name} style={{ background: `var(--${name})` }} />
            ))}
          </div>
        </Part>

        <Part title="세션의 불빛" note="불빛 옆에는 늘 낱말이 있습니다. 색을 못 봐도 읽을 수 있습니다.">
          <ul className="lines">
            {STATES.map(({ state, word }) => (
              <li key={state} className="line" data-state={state}>
                <div className="line-main">
                  <span className="state-dot" aria-hidden="true" />
                  <span className="line-text">
                    <span className="line-title">결제 오류 고치기</span>
                    <span className="line-about">{word}, shop</span>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </Part>

        <Part title="글자">
          {TYPE.map(([size, use]) => (
            <div key={size} className="gallery-row">
              <span style={{ fontSize: `var(${size})` }}>{use}</span>
              <code className="quiet">{size}</code>
            </div>
          ))}
        </Part>

        <Part title="간격, 모서리, 그림자">
          <Row>
            {SPACE.map(name => (
              <span key={name} className="gallery-space">
                <i style={{ width: `var(${name})`, height: `var(${name})` }} />
                <code>{name.slice(2)}</code>
              </span>
            ))}
          </Row>
          <div className="gallery-tokens">
            {RADII.map(name => (
              <Token key={name} name={name.slice(2)} style={{ background: 'var(--panel-2)', borderRadius: `var(${name})` }} />
            ))}
            {SHADOWS.map(name => (
              <Token key={name} name={name.slice(2)} style={{ background: 'var(--float)', boxShadow: `var(${name})` }} />
            ))}
          </div>
        </Part>

        <Part title="아이콘" note="선 그림 한 벌, 세 크기. 말 없이 아이콘만 있는 버튼에는 이름표가 붙습니다.">
          <Row>
            {ICON_NAMES.map(name => (
              <span key={name} title={name}>
                <Icon name={name} />
              </span>
            ))}
          </Row>
          <Row>
            {(Object.keys(ICON_PX) as IconSize[]).map(size => (
              <IconButton key={size} icon="settings" size={size} label={`설정 ${size}`} />
            ))}
            <IconButton icon="settings" label="켜진 상태" on />
            <IconButton icon="settings" label="못 누르는 상태" disabled />
          </Row>
        </Part>

        <Part title="버튼" note="한 화면에 primary는 하나입니다. 되돌릴 수 없는 일만 danger로 씁니다.">
          {SIZES.map(size => (
            <Row key={size}>
              {VARIANTS.map(variant => (
                <Button key={variant} variant={variant} size={size}>
                  {variant}
                </Button>
              ))}
              <Button size={size} disabled>
                disabled
              </Button>
            </Row>
          ))}
        </Part>

        <Part title="배지">
          {FILLS.map(fill => (
            <Row key={fill}>
              {TONES.filter(tone => fill !== 'solid' || ['accent', 'good', 'warn'].includes(tone)).map(tone => (
                <Badge key={tone} tone={tone} fill={fill}>
                  {fill} {tone}
                </Badge>
              ))}
            </Row>
          ))}
          <Row>
            <Badge shape="count" tone="warn">
              3
            </Badge>
            <Badge shape="pill">pill</Badge>
            <kbd>⌘K</kbd>
          </Row>
          <div className="chips" role="group" aria-label="추천">
            <Chip onClick={noop}>pnpm test</Chip>
            <Chip on onClick={noop}>
              pnpm check
            </Chip>
          </div>
        </Part>

        <Part title="입력">
          <Field label="이름">
            <Input placeholder="예: 결제 화면" />
          </Field>
          <Field label="폴더" error="폴더를 찾지 못했습니다. 경로를 확인하세요.">
            <Input defaultValue="~/projects/shp" aria-invalid />
          </Field>
          <Field label="할 말">
            <TextArea rows={3} placeholder="무엇을 바꿀지 적으세요" />
          </Field>
        </Part>

        <Part title="고르기" note="둘에서 다섯은 나란히, 설명이 필요하면 줄로, 많으면 목록에서 고릅니다.">
          <Row>
            <Segmented label="보기" value={segment} onChange={setSegment} items={[{ key: 'a', label: '전체' }, { key: 'b', label: '보냄 2' }, { key: 'c', label: '해결됨' }]} />
            <Picker label="폴더" icon="folder" value={choice === 'a' ? 'shop' : 'blog'}>
              <MenuItem checked={choice === 'a'} hint="~/projects/shop" onSelect={() => setChoice('a')}>
                shop
              </MenuItem>
              <MenuItem checked={choice === 'b'} hint="~/projects/blog" onSelect={() => setChoice('b')}>
                blog
              </MenuItem>
            </Picker>
            <Picker label="기간" named value="지난 7일">
              <MenuItem checked onSelect={noop}>
                지난 7일
              </MenuItem>
            </Picker>
            <span ref={menuBox}>
              <IconButton icon="more" label="더 보기" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(open => !open)} />
              {menu && (
                <Menu label="견본" within={menuBox} onClose={() => setMenu(false)}>
                  <MenuTitle>세션</MenuTitle>
                  <MenuItem icon="settings" onSelect={noop}>
                    이름 바꾸기
                  </MenuItem>
                  <MenuItem disabled onSelect={noop}>
                    못 고르는 항목
                  </MenuItem>
                  <MenuSeparator />
                  <MenuItem onSelect={noop}>세션 닫기</MenuItem>
                </Menu>
              )}
            </span>
          </Row>
          <Choices
            label="어디에서 쓰나요?"
            value={choice}
            onChange={setChoice}
            items={[
              { key: 'a', label: '같은 Wi-Fi에서', hint: '집이나 사무실 안에서만 씁니다.' },
              { key: 'b', label: '어디서나', hint: '밖에서도 답할 수 있습니다.' },
            ]}
          />
        </Part>

        <Part title="설정 줄">
          <SettingGroup title="알림">
            <SettingRow title="끝나면 알리기" hint="세션이 일을 마치면 알립니다." more="창을 보고 있을 때는 알리지 않습니다.">
              <Switch checked={on} label="끝나면 알리기" onChange={() => setOn(now => !now)} />
            </SettingRow>
            <SettingRow title="못 바꾸는 설정">
              <Switch checked={false} disabled label="못 바꾸는 설정" onChange={noop} />
            </SettingRow>
          </SettingGroup>
        </Part>

        <Part title="알림과 빈 상태">
          <Notice tone="info">알려 둘 일입니다.</Notice>
          <Notice tone="warn" title="세션과 연결이 끊겨 다시 잇는 중입니다">
            터미널은 계속 돌아갑니다.
          </Notice>
          <Notice tone="error" title="저장하지 못했습니다" action={<Button size="sm">다시 시도</Button>}>
            디스크에 남은 공간이 없습니다.
          </Notice>
          <Toast
            onDismiss={noop}
            toasts={[
              { id: 1, text: '답을 보냈습니다.', kind: 'good', action: { label: '되돌리기', run: noop } },
              { id: 2, text: '보내지 못했습니다.', kind: 'bad' },
              { id: 3, text: '세션이 하던 일을 마치면 읽습니다.', kind: 'info' },
            ]}
          />
          <EmptyState title="저장한 개발 서버가 없습니다" action={<Button variant="primary">개발 서버 추가</Button>}>
            자주 켜는 서버를 저장해 두면 다음부터 버튼 하나로 켭니다.
          </EmptyState>
          <p>
            짧은 설명입니다.
            <More>자세한 설명은 눌러야 보입니다.</More>
          </p>
          <Fold title="접어 둔 것">
            <p>자주 보지 않는 것은 이름 아래에 접어 둡니다.</p>
          </Fold>
        </Part>

        <Part title="창">
          <Row>
            <Button onClick={() => setDialog('plain')}>창 열기</Button>
            <Button onClick={() => setDialog('ask')}>확인 묻기</Button>
          </Row>
          {dialog === 'plain' && (
            <Dialog label="견본 창" onClose={() => setDialog(null)}>
              <h2>견본 창</h2>
              <p>Tab은 창 안에서만 돌고 Esc로 닫습니다.</p>
              <div className="dialog-actions">
                <Button onClick={() => setDialog(null)}>닫기</Button>
              </div>
            </Dialog>
          )}
          {dialog === 'ask' && (
            <Confirm title="세션을 닫을까요? 결제 오류 고치기" action="세션 닫기" onConfirm={noop} onClose={() => setDialog(null)}>
              <p>하던 일이 멈춥니다. 대화는 지난 세션에 남습니다.</p>
            </Confirm>
          )}
        </Part>

        <Part title="답하는 카드" note="여기서 누른 답은 어디로도 가지 않습니다.">
          <div inert>
            <div className="asks">
              <QuestionCard q={QUESTION} from="결제 오류 고치기, shop" reach="live" />
              <ApprovalItem a={APPROVAL} from="결제 오류 고치기, shop" onAnswer={noop} />
              <TrustAsk term={TERM} from="결제 오류 고치기, shop" onClose={noop} />
            </div>
          </div>
        </Part>

        <Part title="기록">
          <LogLines events={EVENTS} />
          <Card sunk pad="sm">
            판 안의 판
          </Card>
        </Part>
      </div>
    </Page>
  )
}
