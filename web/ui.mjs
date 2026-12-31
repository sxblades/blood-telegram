// Pure helpers for the page: text formatting (Telegram entities both ways), dates, sizes, avatars, strings.
// No DOM access here, so js/check_ui.mjs can test it in plain Node.

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- strings (Russian and English) ----------
const STR = {
  ru: {
    chats: 'Чаты', all: 'Все чаты', archive: 'Архив', saved: 'Избранное', settings: 'Настройки', night: 'Ночной режим', logout: 'Выйти',
    search: 'Поиск', searchChats: 'Чаты и люди', searchMessages: 'Сообщения', nothing: 'Ничего не найдено', message: 'Сообщение',
    online: 'в сети', recently: 'был(а) недавно', lastWeek: 'был(а) на этой неделе', lastMonth: 'был(а) в этом месяце', lastSeen: 'был(а) в сети',
    members: 'участников', subscribers: 'подписчиков', typing: 'печатает…', you: 'Вы', today: 'Сегодня', yesterday: 'Вчера',
    reply: 'Ответить', edit: 'Изменить', copy: 'Копировать текст', forward: 'Переслать', del: 'Удалить', delAll: 'Удалить у всех', delMe: 'Удалить у меня',
    editing: 'Редактирование', replyTo: 'Ответ', forwardTo: 'Переслать в…', forwarded: 'Переслано от', edited: 'изм.', cancel: 'Отмена', save: 'Сохранить',
    mute: 'Выключить уведомления', unmute: 'Включить уведомления', muted: 'без звука', info: 'Информация', bio: 'О себе', username: 'Имя пользователя', phone: 'Телефон',
    profile: 'Мой профиль', editProfile: 'Изменить профиль', first: 'Имя', last: 'Фамилия', general: 'Основные', notifications: 'Уведомления',
    privacy: 'Конфиденциальность', sessions: 'Активные сеансы', terminate: 'Завершить', thisDevice: 'Это устройство', folders: 'Папки с чатами',
    language: 'Язык', theme: 'Тема', themeLight: 'Светлая', themeDark: 'Тёмная', themeSystem: 'Как в системе', accent: 'Цвет акцента',
    textSize: 'Размер текста', enterSends: 'Отправка по Enter', desktopNotes: 'Уведомления на рабочем столе', sound: 'Звук', previews: 'Показывать текст',
    about: 'О клиенте', core: 'Ядро MTProto на Blood (WebAssembly)', data: 'Данные', clearCache: 'Очистить кэш файлов', download: 'Скачать',
    attach: 'Прикрепить', sendPhoto: 'Отправить как фото', sendFile: 'Отправить файлом', caption: 'Подпись', uploading: 'Загрузка', loading: 'Загрузка…',
    pickChat: 'Выберите чат, чтобы начать переписку', readOnly: 'Только чтение', photo: 'Фото', video: 'Видео', voice: 'Голосовое сообщение',
    round: 'Видеосообщение', gif: 'GIF', sticker: 'Стикер', file: 'Файл', audio: 'Аудио', service: 'Сервисное сообщение', emoji: 'Эмодзи',
    newMessage: 'Новое сообщение', newGroup: 'Создать группу', newChannel: 'Создать канал', contacts: 'Контакты', groupName: 'Название группы', channelName: 'Название канала',
    description: 'Описание', create: 'Создать', next: 'Далее', vote: 'Голосовать', votes: 'голосов', poll: 'Опрос', quiz: 'Викторина', retract: 'Отменить голос',
    stickers: 'Стикеры', changePhoto: 'Изменить фото', membersList: 'Участники', online2: 'в сети',
    pvKey0: 'Номер телефона', pvKey1: 'Время захода', pvKey2: 'Фотография профиля', pvKey3: 'Пересылка сообщений', pvKey4: 'Звонки', pvKey5: 'Приглашения в группы',
    whoCan: 'Кто может видеть', everybody: 'Все', myContacts: 'Мои контакты', nobody: 'Никто', alwaysShare: 'Всегда показывать', neverShare: 'Никогда не показывать', addUsers: 'Добавить пользователей',
    blockedUsers: 'Заблокированные', blockUser: 'Заблокировать пользователя', unblock: 'Разблокировать', twoStep: 'Облачный пароль', on: 'Вкл', off: 'Выкл', none: 'Нет',
    username: 'Имя пользователя', usernameHint: 'От 5 символов: a–z, 0–9 и _', usernameFree: (v) => `@${v} свободно`, usernameTaken: 'Это имя уже занято', usernameBad: 'Недопустимое имя',
    editChat: 'Изменить', inviteLink: 'Ссылка-приглашение', addMembers: 'Добавить участников', removeMember: 'Удалить из группы', linkCopied: 'Ссылка скопирована',
    mute1h: 'Без звука на 1 час', mute8h: 'Без звука на 8 часов', mute2d: 'Без звука на 2 дня', muteForever: 'Без звука навсегда',
    scheduled: 'Отложенные сообщения', sendLater: 'Отправить позже', schedule: 'Запланировать', scheduledFor: 'Будет отправлено', sendNow: 'Отправить сейчас', pickLater: 'Выберите время в будущем',
    addContact: 'Добавить контакт', deleteContact: 'Удалить контакт', contactAdded: 'Контакт добавлен', notOnTelegram: 'Этого номера нет в Telegram', add: 'Добавить',
    hideSender: 'Скрыть имя отправителя', link: 'Копировать ссылку',
    owner: 'владелец', adminRole: 'админ', makeAdmin: 'Назначить админом', dismissAdmin: 'Снять с админов',
    readBy: 'Прочитали',
    chatBg: 'Фон чата', default: 'По умолчанию', ownColor: 'Свой цвет', recent: 'Недавние', allEmoji: 'Все',
    newFolder: 'Новая папка', folderName: 'Название папки', included: 'Включённые чаты', excluded: 'Исключённые чаты', addChats: 'Добавить чаты', deleteFolder: 'Удалить папку', folderEmpty: 'Добавьте чаты или типы чатов', chatsN: 'чатов',
    ft_contacts: 'Контакты', ft_non_contacts: 'Не контакты', ft_groups: 'Группы', ft_broadcasts: 'Каналы', ft_bots: 'Боты', ft_exclude_muted: 'Без звука', ft_exclude_read: 'Прочитанные', ft_exclude_archived: 'Архив',
    sh_media: 'Медиа', sh_files: 'Файлы', sh_links: 'Ссылки', sh_voice: 'Голосовые',
    allReactions: 'Все реакции',
    openLink: 'Открыть ссылку?', open: 'Открыть', badLink: 'Эту ссылку нельзя открыть', copied: 'Скопировано', unsupportedButton: 'Эта кнопка пока не поддерживается',
    noMessagesThen: 'С этой даты сообщений нет',
    scopeUsers: 'Личные чаты', scopeGroups: 'Группы', scopeChannels: 'Каналы', exceptions: (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'исключение' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'исключения' : 'исключений'}`,
    autoDelete: 'Автоудаление сообщений', autoDeleteHint: 'Новые сообщения в этом чате будут удаляться через выбранное время.', slowMode: 'Медленный режим', slowModeHint: 'Участники смогут отправлять одно сообщение в выбранный промежуток.', endOthers: 'Завершить все другие сеансы', endOthersAsk: 'Завершить все сеансы, кроме этого?', othersEnded: 'Другие сеансы завершены',
    apiHint: 'my.telegram.org → API development tools. Хранится только в этом браузере.', continue: 'Продолжить', importLabel: 'Уже вошли через js/tg.mjs? Загрузите session.json', importHint: 'Файл ~/.config/blood-telegram/session.json читается в этой вкладке и хранится только в этом браузере; код не нужен.', importing: (dc) => `загружаю сеанс для DC${dc}`, importFailed: 'не удалось загрузить', askPhone: 'Номер телефона (в международном формате)', askCode: 'Код из Telegram', askPassword: 'Облачный пароль', sentVia: (how) => `отправлен через ${how}`, signedInAs: 'вход выполнен:', error: 'ошибка',
    act_typing: 'печатает…', act_voice: 'записывает голосовое…', act_round: 'записывает видеосообщение…', act_video: 'отправляет видео…', act_photo: 'отправляет фото…', act_file: 'отправляет файл…', act_sticker: 'выбирает стикер…', act_location: 'выбирает место…', act_contact: 'выбирает контакт…', act_game: 'играет…',
    stickersPage: 'Стикеры', mySets: 'Мои наборы', findSets: 'Найти наборы', stickersN: 'стик.', view: 'Открыть', addStickers: (n) => `Добавить ${n} ${n % 10 === 1 && n % 100 !== 11 ? 'стикер' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'стикера' : 'стикеров'}`, removeStickers: 'Удалить набор', stickersAdded: 'Набор добавлен', stickersRemoved: 'Набор удалён',
    commentsN: (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'комментарий' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'комментария' : 'комментариев'}`, leaveComment: 'Прокомментировать', commentsTitle: 'Комментарии', noComments: 'Пока нет комментариев',
    topic: 'Тема', newTopic: 'Новая тема', topicName: 'Название темы', topicsN: (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'тема' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'темы' : 'тем'}`,
    dataStorage: 'Данные и память', devices: 'Устройства', data: 'Данные и память', autoDownload: 'Автозагрузка медиа', photos: 'Фото', videosGifs: 'Видео и GIF', autoplay: 'Автовоспроизведение',
    unreadMessages: 'Непрочитанные сообщения',
    joinChannel: 'Подписаться', joinGroup: 'Вступить в группу', joinedChannel: 'Вы подписались на канал', joinedGroup: 'Вы вступили в группу', noSuchUser: 'Такого имени пользователя нет',
    addLink: 'Добавить ссылку',
    asSpoiler: 'Скрыть под спойлер',
    tabChats: 'Чаты', tabMedia: 'Медиа', tabLinks: 'Ссылки', tabFiles: 'Файлы', tabMusic: 'Музыка', tabVoice: 'Голосовые',
    send: 'Отправить', photoOrVideo: 'Фото или видео', fileItem: 'Файл', location: 'Геопозиция', liveLocation: 'Трансляция геопозиции', contactItem: 'Контакт', openMap: 'Открыть карту', sendMessageTo: 'Написать', sendLocation: 'Отправить геопозицию', locating: 'Определяю местоположение…', noLocation: 'Браузер не дал доступ к геопозиции', shareContact: 'Отправить контакт', newPoll: 'Новый опрос', pollQuestion: 'Вопрос', pollOption: 'Вариант ответа', addOption: 'Добавить вариант', anonymous: 'Анонимное голосование', multipleAnswers: 'Несколько вариантов ответа', quizMode: 'Режим викторины', rightAnswer: 'Отметьте правильный ответ', pollNeeds: 'Нужен вопрос и хотя бы два варианта', dice: 'Кубик', diceValue: (v) => `Выпало: ${v}`,
    pinMsg: 'Закрепить', unpinMsg: 'Открепить', pinForBoth: 'Также закрепить для', notifyAll: 'Уведомить всех участников',
    pin: 'Закрепить', unpin: 'Открепить', markRead: 'Отметить прочитанным', markUnread: 'Отметить непрочитанным', toArchive: 'В архив', fromArchive: 'Вернуть из архива',
    deleteChat: 'Удалить чат', leave: 'Покинуть', alsoFor: 'Также удалить для', select: 'Выбрать', selected: 'выбрано', gifs: 'GIF', recording: 'Запись…', micDenied: 'Нет доступа к микрофону',
    connecting: 'Соединение…', draft: 'Черновик', pinnedMsg: 'Закреплённое сообщение', play: 'Воспроизвести',
    commonChats: 'общих чатов', back: 'Назад', close: 'Закрыть', jump: 'К последним', unread: 'Непрочитанные', spoiler: 'спойлер', pinned: 'Закреплён',
  },
  en: {
    chats: 'Chats', all: 'All chats', archive: 'Archive', saved: 'Saved Messages', settings: 'Settings', night: 'Night mode', logout: 'Log out',
    search: 'Search', searchChats: 'Chats and people', searchMessages: 'Messages', nothing: 'Nothing found', message: 'Message',
    online: 'online', recently: 'last seen recently', lastWeek: 'last seen within a week', lastMonth: 'last seen within a month', lastSeen: 'last seen',
    members: 'members', subscribers: 'subscribers', typing: 'typing…', you: 'You', today: 'Today', yesterday: 'Yesterday',
    reply: 'Reply', edit: 'Edit', copy: 'Copy text', forward: 'Forward', del: 'Delete', delAll: 'Delete for everyone', delMe: 'Delete for me',
    editing: 'Editing', replyTo: 'Reply to', forwardTo: 'Forward to…', forwarded: 'Forwarded from', edited: 'edited', cancel: 'Cancel', save: 'Save',
    mute: 'Mute', unmute: 'Unmute', muted: 'muted', info: 'Info', bio: 'Bio', username: 'Username', phone: 'Phone',
    profile: 'My profile', editProfile: 'Edit profile', first: 'First name', last: 'Last name', general: 'General', notifications: 'Notifications',
    privacy: 'Privacy and security', sessions: 'Active sessions', terminate: 'Terminate', thisDevice: 'This device', folders: 'Chat folders',
    language: 'Language', theme: 'Theme', themeLight: 'Light', themeDark: 'Dark', themeSystem: 'System', accent: 'Accent color',
    textSize: 'Text size', enterSends: 'Send with Enter', desktopNotes: 'Desktop notifications', sound: 'Sound', previews: 'Show message text',
    about: 'About', core: 'MTProto core in Blood (WebAssembly)', data: 'Data', clearCache: 'Clear file cache', download: 'Download',
    attach: 'Attach', sendPhoto: 'Send as photo', sendFile: 'Send as file', caption: 'Caption', uploading: 'Uploading', loading: 'Loading…',
    pickChat: 'Select a chat to start messaging', readOnly: 'Read only', photo: 'Photo', video: 'Video', voice: 'Voice message',
    round: 'Video message', gif: 'GIF', sticker: 'Sticker', file: 'File', audio: 'Audio', service: 'Service message', emoji: 'Emoji',
    newMessage: 'New message', newGroup: 'New group', newChannel: 'New channel', contacts: 'Contacts', groupName: 'Group name', channelName: 'Channel name',
    description: 'Description', create: 'Create', next: 'Next', vote: 'Vote', votes: 'votes', poll: 'Poll', quiz: 'Quiz', retract: 'Retract vote',
    stickers: 'Stickers', changePhoto: 'Change photo', membersList: 'Members', online2: 'online',
    pvKey0: 'Phone number', pvKey1: 'Last seen & online', pvKey2: 'Profile photo', pvKey3: 'Forwarded messages', pvKey4: 'Calls', pvKey5: 'Group invites',
    whoCan: 'Who can see', everybody: 'Everybody', myContacts: 'My contacts', nobody: 'Nobody', alwaysShare: 'Always share with', neverShare: 'Never share with', addUsers: 'Add users',
    blockedUsers: 'Blocked users', blockUser: 'Block a user', unblock: 'Unblock', twoStep: 'Two-step verification', on: 'On', off: 'Off', none: 'None',
    username: 'Username', usernameHint: '5+ characters: a–z, 0–9 and _', usernameFree: (v) => `@${v} is available`, usernameTaken: 'This username is taken', usernameBad: 'Invalid username',
    editChat: 'Edit', inviteLink: 'Invite link', addMembers: 'Add members', removeMember: 'Remove from group', linkCopied: 'Link copied',
    mute1h: 'Mute for 1 hour', mute8h: 'Mute for 8 hours', mute2d: 'Mute for 2 days', muteForever: 'Mute forever',
    scheduled: 'Scheduled messages', sendLater: 'Send later', schedule: 'Schedule', scheduledFor: 'Will be sent', sendNow: 'Send now', pickLater: 'Pick a time in the future',
    addContact: 'Add contact', deleteContact: 'Delete contact', contactAdded: 'Contact added', notOnTelegram: 'This number is not on Telegram', add: 'Add',
    hideSender: 'Hide sender name', link: 'Copy link',
    owner: 'owner', adminRole: 'admin', makeAdmin: 'Make admin', dismissAdmin: 'Dismiss admin',
    readBy: 'Seen by',
    chatBg: 'Chat background', default: 'Default', ownColor: 'Custom color', recent: 'Recent', allEmoji: 'All',
    newFolder: 'New folder', folderName: 'Folder name', included: 'Included chats', excluded: 'Excluded chats', addChats: 'Add chats', deleteFolder: 'Delete folder', folderEmpty: 'Add chats or chat types', chatsN: 'chats',
    ft_contacts: 'Contacts', ft_non_contacts: 'Non-contacts', ft_groups: 'Groups', ft_broadcasts: 'Channels', ft_bots: 'Bots', ft_exclude_muted: 'Muted', ft_exclude_read: 'Read', ft_exclude_archived: 'Archived',
    sh_media: 'Media', sh_files: 'Files', sh_links: 'Links', sh_voice: 'Voice',
    allReactions: 'All reactions',
    openLink: 'Open this link?', open: 'Open', badLink: 'This link can\'t be opened', copied: 'Copied', unsupportedButton: 'This button is not supported yet',
    noMessagesThen: 'No messages from that date',
    scopeUsers: 'Private chats', scopeGroups: 'Groups', scopeChannels: 'Channels', exceptions: (n) => `${n} exception${n === 1 ? '' : 's'}`,
    autoDelete: 'Auto-delete messages', autoDeleteHint: 'New messages in this chat will be deleted after the chosen time.', slowMode: 'Slow mode', slowModeHint: 'Members can send one message per chosen interval.', endOthers: 'Terminate all other sessions', endOthersAsk: 'Terminate all sessions except this one?', othersEnded: 'Other sessions terminated',
    apiHint: 'my.telegram.org → API development tools. Kept in this browser only.', continue: 'Continue', importLabel: 'Already signed in with js/tg.mjs? Import session.json', importHint: '~/.config/blood-telegram/session.json is read in this tab and kept in this browser only; no code needed.', importing: (dc) => `importing session for DC${dc}`, importFailed: 'import failed', askPhone: 'Phone number (international format)', askCode: 'Code from Telegram', askPassword: '2FA password', sentVia: (how) => `sent via ${how}`, signedInAs: 'signed in as', error: 'error',
    act_typing: 'typing…', act_voice: 'recording a voice message…', act_round: 'recording a video message…', act_video: 'sending a video…', act_photo: 'sending a photo…', act_file: 'sending a file…', act_sticker: 'choosing a sticker…', act_location: 'choosing a location…', act_contact: 'choosing a contact…', act_game: 'playing a game…',
    stickersPage: 'Stickers', mySets: 'My sets', findSets: 'Find sets', stickersN: 'stickers', view: 'View', addStickers: (n) => `Add ${n} stickers`, removeStickers: 'Remove set', stickersAdded: 'Set added', stickersRemoved: 'Set removed',
    commentsN: (n) => `${n} comment${n === 1 ? '' : 's'}`, leaveComment: 'Leave a comment', commentsTitle: 'Comments', noComments: 'No comments yet',
    topic: 'Topic', newTopic: 'New topic', topicName: 'Topic name', topicsN: (n) => `${n} topic${n === 1 ? '' : 's'}`,
    dataStorage: 'Data and storage', devices: 'Devices', data: 'Data and storage', autoDownload: 'Automatic media download', photos: 'Photos', videosGifs: 'Videos and GIFs', autoplay: 'Autoplay',
    unreadMessages: 'Unread messages',
    joinChannel: 'Join channel', joinGroup: 'Join group', joinedChannel: 'You joined the channel', joinedGroup: 'You joined the group', noSuchUser: 'There is no such username',
    addLink: 'Add a link',
    asSpoiler: 'Hide with a spoiler',
    tabChats: 'Chats', tabMedia: 'Media', tabLinks: 'Links', tabFiles: 'Files', tabMusic: 'Music', tabVoice: 'Voice',
    send: 'Send', photoOrVideo: 'Photo or video', fileItem: 'File', location: 'Location', liveLocation: 'Live location', contactItem: 'Contact', openMap: 'Open map', sendMessageTo: 'Message', sendLocation: 'Send location', locating: 'Finding your location…', noLocation: 'The browser did not share the location', shareContact: 'Share contact', newPoll: 'New poll', pollQuestion: 'Question', pollOption: 'Option', addOption: 'Add an option', anonymous: 'Anonymous voting', multipleAnswers: 'Multiple answers', quizMode: 'Quiz mode', rightAnswer: 'Mark the right answer', pollNeeds: 'A question and at least two options are needed', dice: 'Dice', diceValue: (v) => `Rolled: ${v}`,
    pinMsg: 'Pin', unpinMsg: 'Unpin', pinForBoth: 'Also pin for', notifyAll: 'Notify all members',
    pin: 'Pin', unpin: 'Unpin', markRead: 'Mark as read', markUnread: 'Mark as unread', toArchive: 'Archive', fromArchive: 'Unarchive',
    deleteChat: 'Delete chat', leave: 'Leave', alsoFor: 'Also delete for', select: 'Select', selected: 'selected', gifs: 'GIFs', recording: 'Recording…', micDenied: 'No access to the microphone',
    connecting: 'Connecting…', draft: 'Draft', pinnedMsg: 'Pinned message', play: 'Play',
    commonChats: 'chats in common', back: 'Back', close: 'Close', jump: 'Jump to latest', unread: 'Unread', spoiler: 'spoiler', pinned: 'Pinned',
  },
};
let lang = 'ru';
export const setLang = (l) => { lang = STR[l] ? l : 'ru'; };
export const getLang = () => lang;
export const t = (k, ...a) => { const v = STR[lang][k] ?? STR.en[k] ?? k; return typeof v === 'function' ? v(...a) : v; };

// ---------- dates and sizes ----------
const pad = (n) => String(n).padStart(2, '0');
export const clock = (unix) => { const d = new Date(unix * 1000); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
export function listTime(unix, now = new Date()) {
  const d = new Date(unix * 1000);
  if (sameDay(d, now)) return clock(unix);
  if (now - d < 6 * 86400e3 && d < now) return d.toLocaleDateString(lang, { weekday: 'short' });
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${String(d.getFullYear()).slice(2)}`;
}
export function dayLabel(unix, now = new Date()) {
  const d = new Date(unix * 1000), y = new Date(now); y.setDate(now.getDate() - 1);
  if (sameDay(d, now)) return t('today');
  if (sameDay(d, y)) return t('yesterday');
  return d.toLocaleDateString(lang, { day: 'numeric', month: 'long', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}
export const dayKey = (unix) => { const d = new Date(unix * 1000); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
export const size = (n) => n >= 1 << 30 ? (n / (1 << 30)).toFixed(1) + ' GB' : n >= 1 << 20 ? (n / (1 << 20)).toFixed(1) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : n + ' B';
export const duration = (s) => `${Math.floor(s / 60)}:${pad(s % 60)}`;

export function statusText(p, now = Date.now() / 1000) {
  if (!p) return '';
  if (p.kind === 'channel') return p.members ? `${p.members.toLocaleString(lang)} ${p.broadcast ? t('subscribers') : t('members')}` : '';
  if (p.kind === 'chat') return p.members ? `${p.members} ${t('members')}` : '';
  if (p.bot) return 'bot';
  const s = p.status || '';
  if (s === 'online') return t('online');
  if (s === 'recently') return t('recently');
  if (s === 'last week') return t('lastWeek');
  if (s === 'last month') return t('lastMonth');
  if (s.startsWith('offline:')) { const ts = Number(s.slice(8)); return `${t('lastSeen')} ${now - ts < 86400 ? clock(ts) : listTime(ts)}`; }
  return '';
}

// ---------- avatars ----------
const COLORS = ['#e17076', '#7bc862', '#e5ca77', '#65aadd', '#a695e7', '#ee7aae', '#6ec9cb', '#faa774'];
export const avatarColor = (id) => COLORS[Number(BigInt(id || 0) % 7n)];
export function initials(name) {
  const w = String(name || '?').trim().split(/\s+/).filter(Boolean);
  const pick = (s) => [...s][0] || '';
  return ((w[0] ? pick(w[0]) : '?') + (w[1] ? pick(w[1]) : '')).toUpperCase();
}

// ---------- entities -> HTML ----------
const SAFE_URL = /^(https?:\/\/|tg:\/\/|mailto:)/i;
export function linkHref(url) {
  if (SAFE_URL.test(url)) return url;
  if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(url)) return 'https://' + url;
  return null;
}
const ORDER = ['pre', 'blockquote', 'text_url', 'url', 'email', 'mention', 'mention_name', 'hashtag', 'bold', 'italic', 'underline', 'strike', 'spoiler', 'code'];
function wrap(type, inner, e, raw) {
  switch (type) {
    case 'bold': return `<b>${inner}</b>`;
    case 'italic': return `<i>${inner}</i>`;
    case 'underline': return `<u>${inner}</u>`;
    case 'strike': return `<s>${inner}</s>`;
    case 'code': return `<code>${inner}</code>`;
    case 'pre': return `<pre>${inner}</pre>`;
    case 'blockquote': return `<blockquote>${inner}</blockquote>`;
    case 'spoiler': return `<span class="spoiler" title="${t('spoiler')}">${inner}</span>`;
    case 'text_url': case 'url': { const h = linkHref(type === 'url' ? raw : e.url); return h ? `<a href="${esc(h)}" target="_blank" rel="noopener noreferrer">${inner}</a>` : inner; }
    case 'email': return `<a href="mailto:${esc(raw)}">${inner}</a>`;
    case 'mention': return `<span class="mention" data-user="${esc(raw.replace(/^@/, ''))}">${inner}</span>`;
    case 'mention_name': return `<span class="mention" data-peer="${esc(e.url || '')}">${inner}</span>`;
    case 'hashtag': return `<span class="mention" data-tag="${esc(raw)}">${inner}</span>`;
  }
  return inner;
}
/// Message text with its entities as safe HTML. Offsets are UTF-16 units, like JS strings.
export function richText(text, entities = []) {
  const ents = entities.filter((e) => ORDER.includes(e.type) && e.length > 0 && e.offset >= 0 && e.offset < text.length);
  const cuts = new Set([0, text.length]);
  for (const e of ents) { cuts.add(e.offset); cuts.add(Math.min(text.length, e.offset + e.length)); }
  const pts = [...cuts].sort((a, b) => a - b);
  let html = '';
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], raw = text.slice(a, b);
    let inner = esc(raw).replace(/\n/g, '<br>');
    const on = ents.filter((e) => e.offset <= a && e.offset + e.length >= b).sort((x, y) => ORDER.indexOf(y.type) - ORDER.indexOf(x.type));
    for (const e of on) inner = wrap(e.type, inner, e, text.slice(e.offset, e.offset + e.length));
    html += inner;
  }
  return html;
}

// ---------- composer markdown -> entities ----------
// **bold**  __italic__  ~~strike~~  ||spoiler||  `code`  ```pre```  [text](https://link)
const MD = [
  [/```(?:([\w+-]+)\n)?([\s\S]+?)```/y, (m) => ({ type: 'pre', text: m[2], url: m[1] || '' })],
  [/`([^`\n]+)`/y, (m) => ({ type: 'code', text: m[1] })],
  [/\*\*([\s\S]+?)\*\*/y, (m) => ({ type: 'bold', text: m[1] })],
  [/__([\s\S]+?)__/y, (m) => ({ type: 'italic', text: m[1] })],
  [/~~([\s\S]+?)~~/y, (m) => ({ type: 'strike', text: m[1] })],
  [/\|\|([\s\S]+?)\|\|/y, (m) => ({ type: 'spoiler', text: m[1] })],
  [/\[([^\]\n]+)\]\(((?:https?:\/\/|tg:\/\/)[^)\s]+)\)/y, (m) => ({ type: 'text_url', text: m[1], url: m[2] })],
];
export function parseMarkdown(src) {
  let out = '', i = 0; const entities = [];
  while (i < src.length) {
    let hit = null;
    for (const [re, mk] of MD) { re.lastIndex = i; const m = re.exec(src); if (m) { hit = [m, mk(m)]; break; } }
    if (!hit) { out += src[i]; i++; continue; }
    const [m, e] = hit;
    if (e.type !== 'pre' && e.type !== 'code' && e.type !== 'text_url') {
      // Formatting can nest: parse the inside and shift its entities.
      const inner = parseMarkdown(e.text);
      entities.push({ type: e.type, offset: out.length, length: inner.text.length });
      for (const x of inner.entities) entities.push({ ...x, offset: x.offset + out.length });
      out += inner.text;
    } else {
      entities.push({ type: e.type, offset: out.length, length: e.text.length, ...(e.url ? { url: e.url } : {}) });
      out += e.text;
    }
    i += m[0].length;
  }
  return { text: out, entities };
}

// ---------- previews ----------
export function mediaLabel(m) {
  if (!m) return '';
  if (m.type === 'photo') return t('photo');
  if (m.type === 'other') return m.label;
  if (m.type === 'geo') return m.duration ? t('liveLocation') : t('location');
  if (m.type === 'venue') return `📍 ${m.title}`;
  if (m.type === 'contact') return `${t('contactItem')}: ${m.name}`;
  if (m.type === 'dice') return m.emoji;
  if (m.type === 'poll') return `📊 ${m.label}`;
  if (m.type === 'webpage') return '';
  if (m.type === 'doc') {
    if (m.kind === 'sticker') return `${m.emoji || ''} ${t('sticker')}`.trim();
    if (m.kind === 'file') return m.name || t('file');
    if (m.kind === 'audio') return m.label || m.name || t('audio');
    return t(m.kind);
  }
  return '';
}
/// Auto-delete periods as the settings show them: 1 day, 1 week, 1 month, or a number of seconds/hours.
export function ttlLabel(sec) {
  const ru = lang === 'ru';
  if (!sec) return ru ? 'Выкл' : 'Off';
  const named = { 86400: ru ? '1 день' : '1 day', 604800: ru ? '1 неделя' : '1 week', 2678400: ru ? '1 месяц' : '1 month', 31536000: ru ? '1 год' : '1 year' };
  if (named[sec]) return named[sec];
  if (sec % 3600 === 0) return ru ? `${sec / 3600} ч` : `${sec / 3600} h`;
  if (sec % 60 === 0) return ru ? `${sec / 60} мин` : `${sec / 60} min`;
  return ru ? `${sec} сек` : `${sec} s`;
}

// The core writes service messages in English; these are the Russian forms (neutral where Russian
// would show a gender we don't know).
const SERVICE_RU = [
  [/^created the group "(.*)"$/s, (x) => `создал(а) группу «${x}»`],
  [/^created the channel "(.*)"$/s, (x) => `Канал «${x}» создан`],
  [/^changed the name to "(.*)"$/s, (x) => `изменил(а) название на «${x}»`],
  [/^created the topic "(.*)"$/s, (x) => `создал(а) тему «${x}»`],
  [/^set messages to auto-delete after (\d+)s$/, (x) => `установил(а) автоудаление сообщений: ${ttlLabel(Number(x))}`],
  [/^changed the photo$/, () => 'изменил(а) фото'],
  [/^removed the photo$/, () => 'удалил(а) фото'],
  [/^joined$/, () => 'вступил(а) в группу'],
  [/^left$/, () => 'покинул(а) группу'],
  [/^joined by invite link$/, () => 'вступил(а) по ссылке-приглашению'],
  [/^joined after a request$/, () => 'вступил(а) после одобрения заявки'],
  [/^pinned a message$/, () => 'закрепил(а) сообщение'],
  [/^history cleared$/, () => 'История очищена'],
  [/^video call$/, () => 'Видеозвонок'],
  [/^call$/, () => 'Звонок'],
  [/^group call$/, () => 'Групповой звонок'],
  [/^joined Telegram$/, () => 'теперь в Telegram'],
  [/^took a screenshot$/, () => 'сделал(а) снимок экрана'],
  [/^disabled the auto-delete timer$/, () => 'отключил(а) автоудаление сообщений'],
  [/^group upgraded to a supergroup$/, () => 'Группа преобразована в супергруппу'],
  [/^service message$/, () => 'Сервисное сообщение'],
];
export function serviceText(text) {
  if (lang === 'ru') for (const [re, f] of SERVICE_RU) { const m = re.exec(text); if (m) return f(m[1]); }
  const ttl = /^set messages to auto-delete after (\d+)s$/.exec(text);
  return ttl ? `set messages to auto-delete after ${ttlLabel(Number(ttl[1]))}` : text;
}
/// Voice waveforms as Telegram packs them: 5-bit samples (0..31), little-endian bit order.
export function unpackWave(hex) {
  if (!hex) return [];
  const b = new Uint8Array(hex.match(/../g).map((x) => parseInt(x, 16))), n = Math.floor(b.length * 8 / 5), out = [];
  for (let i = 0; i < n; i++) { const bit = i * 5, j = bit >> 3, v = (b[j] | ((b[j + 1] || 0) << 8)) >> (bit & 7); out.push(v & 31); }
  return out;
}
export function packWave(samples) {
  const b = new Uint8Array(Math.ceil(samples.length * 5 / 8));
  samples.forEach((v, i) => { const bit = i * 5, j = bit >> 3, x = (Math.max(0, Math.min(31, v | 0)) << (bit & 7)); b[j] |= x & 255; if (j + 1 < b.length) b[j + 1] |= x >> 8; });
  return b;
}
/// Resamples a waveform to `n` bars (peaks), for drawing.
export function waveBars(samples, n) {
  if (!samples.length) return new Array(n).fill(2);
  return Array.from({ length: n }, (_, i) => { const a = Math.floor(i * samples.length / n), z = Math.max(a + 1, Math.floor((i + 1) * samples.length / n)); return Math.max(...samples.slice(a, z)); });
}
export const previewText = (m) => m ? (m.service ? serviceText(m.service) : [mediaLabel(m.media), m.text].filter(Boolean).join(m.text && m.media ? ', ' : '')) : '';
export const QUICK_REACTIONS = ['👍', '❤', '🔥', '😂', '😮', '😢', '🙏', '👎'];
export const EMOJI = '😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😗 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😮 😯 😲 😳 🥺 😢 😭 😤 😠 😡 🤯 😱 😨 😰 😥 😓 🤤 😴 🥱 😷 🤒 🤕 🤢 🤮 🥵 🥶 🥴 😵 🤠 🥳 😎 🤓 🧐 👍 👎 👌 ✌ 🤞 🤟 🤘 👋 👏 🙌 🙏 💪 ❤ 🧡 💛 💚 💙 💜 🖤 💔 💯 🔥 ⭐ ✨ 🎉 🎁 ✅ ❌ ⚡ 💡 📌 🚀'.split(' ');
