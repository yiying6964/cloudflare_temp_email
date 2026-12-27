<script setup>
import { ref, h, onMounted, watch, computed } from 'vue';
import { NBadge, NButton, NDropdown, NIcon, NMenu, useMessage } from 'naive-ui'
import { useElementSize } from '@vueuse/core'
import { useScopedI18n } from '@/i18n/app'

import { useGlobalState } from '../../store'
import { api } from '../../api'
import { hashPassword, utcToLocalDate } from '../../utils'
import { renderAddressExpiryCell, useNowMs } from '../../utils/address-expiry-cell'
import { MenuFilled, MoreHorizRound, TableRowsOutlined, ViewListOutlined } from '@vicons/material'
import AddressCredentialModal from '../../components/AddressCredentialModal.vue'

const {
    loading, adminTab, openSettings,
    adminMailTabAddress, adminSendBoxTabAddress, adminMailSubTab,
    useUTCDate
} = useGlobalState()
const message = useMessage()

const { t, locale } = useScopedI18n('views.admin.Account')
const nowMs = useNowMs()
const pane = ref(null)
const { width } = useElementSize(pane)
const privateSite = computed(() => !!openSettings.value.enablePrivateInbox)
const narrow = computed(() => privateSite.value && width.value < 1000)
const fullTable = ref(false)
const compact = computed(() => narrow.value && !fullTable.value)
const numberFormat = computed(() => new Intl.NumberFormat(locale.value))

function openMailbox(address, tab) {
    const target = tab === 'sendBox' ? adminSendBoxTabAddress : adminMailTabAddress;
    target.value = address;
    adminMailSubTab.value = tab;
    adminTab.value = 'mails';
}

const showEmailCredential = ref(false)
const curEmailCredential = ref("")
const curEmailAddress = ref("")
const curDeleteAddressId = ref(0);
const curClearInboxAddressId = ref(0);
const curClearSentItemsAddressId = ref(0);
const showResetPassword = ref(false);
const curResetPasswordAddressId = ref(0);
const newPassword = ref('');

// Multi-action mode state
const checkedRowKeys = ref([]);
const showMultiActionModal = ref(false);
const multiActionProgress = ref({ percentage: 0, tip: '0/0' });
const multiActionTitle = ref('');

const selectedCount = computed(() => checkedRowKeys.value.length);
const showMultiActionBar = computed(() => checkedRowKeys.value.length > 0);

const addressQuery = ref("")
const sortBy = ref("")
const sortOrder = ref("")

const data = ref([])
const count = ref(0)
const page = ref(1)
const pageSize = ref(20)
const showDeleteAccount = ref(false)
const showClearInbox = ref(false)
const showClearSentItems = ref(false)

const showCredential = async (row) => {
    try {
        curEmailAddress.value = row.name
        curEmailCredential.value = await api.adminShowAddressCredential(row.id)
        showEmailCredential.value = true
    } catch (error) {
        message.error(error.message || "error");
        showEmailCredential.value = false
        curEmailCredential.value = ""
        curEmailAddress.value = ""
    }
}

const deleteEmail = async () => {
    try {
        await api.adminDeleteAddress(curDeleteAddressId.value)
        message.success(t("success"));
        await fetchData()
    } catch (error) {
        message.error(error.message || "error");
    } finally {
        showDeleteAccount.value = false
    }
}

const clearInbox = async () => {
    try {
        await api.fetch(`/admin/clear_inbox/${curClearInboxAddressId.value}`, {
            method: 'DELETE'
        });
        message.success(t("success"));
        await fetchData()
    } catch (error) {
        message.error(error.message || "error");
    } finally {
        showClearInbox.value = false
    }
}

const clearSentItems = async () => {
    try {
        await api.fetch(`/admin/clear_sent_items/${curClearSentItemsAddressId.value}`, {
            method: 'DELETE'
        });
        message.success(t("success"));
        await fetchData()
    } catch (error) {
        message.error(error.message || "error");
    } finally {
        showClearSentItems.value = false
    }
}

const resetPassword = async () => {
    const normalizedPassword = newPassword.value.trim()
    if (!normalizedPassword) {
        message.error(t("newPassword"));
        return;
    }
    try {
        await api.fetch(`/admin/address/${curResetPasswordAddressId.value}/reset_password`, {
            method: 'POST',
            body: JSON.stringify({
                password: await hashPassword(normalizedPassword)
            })
        });
        message.success(t("passwordResetSuccess"));
        newPassword.value = '';
        showResetPassword.value = false;
    } catch (error) {
        message.error(error.message || "error");
    }
}

// Multi-action mode functions
const multiActionSelectAll = () => {
    checkedRowKeys.value = data.value.map(item => item.id);
}

const multiActionUnselectAll = () => {
    checkedRowKeys.value = [];
}

// 通用批量操作函数
const executeBatchOperation = async ({
    shouldSkip = () => false,
    apiCall,
    title,
    operationName = 'operation'
}) => {
    try {
        loading.value = true;
        const selectedAddresses = data.value.filter((item) =>
            checkedRowKeys.value.includes(item.id)
        );

        if (selectedAddresses.length === 0) {
            message.error(t('pleaseSelectAddress'));
            return;
        }

        const failedIds = [];
        const totalCount = selectedAddresses.length;

        multiActionProgress.value = {
            percentage: 0,
            tip: `0/${totalCount}`
        };
        multiActionTitle.value = title;
        showMultiActionModal.value = true;

        for (const [index, address] of selectedAddresses.entries()) {
            try {
                if (!shouldSkip(address)) {
                    await apiCall(address.id);
                }
            } catch (error) {
                console.error(`${operationName} failed for address ${address.id}:`, error);
                failedIds.push(address.id);
            }
            multiActionProgress.value = {
                percentage: Math.floor((index + 1) / totalCount * 100),
                tip: `${index + 1}/${totalCount}`
            };
        }

        await fetchData();
        checkedRowKeys.value = failedIds;
        message.success(t("success"));
    } catch (error) {
        message.error(error.message || "error");
    } finally {
        loading.value = false;
    }
}

const multiActionDeleteAccounts = async () => {
    await executeBatchOperation({
        apiCall: (id) => api.adminDeleteAddress(id),
        title: t('multiDelete') + ' ' + t('success'),
        operationName: 'Delete'
    });
}

const multiActionClearInbox = async () => {
    await executeBatchOperation({
        shouldSkip: (address) => address.mail_count <= 0,
        apiCall: (id) => api.fetch(`/admin/clear_inbox/${id}`, {
            method: 'DELETE'
        }),
        title: t('multiClearInbox') + ' ' + t('success'),
        operationName: 'ClearInbox'
    });
}

const multiActionClearSentItems = async () => {
    await executeBatchOperation({
        shouldSkip: (address) => address.send_count <= 0,
        apiCall: (id) => api.fetch(`/admin/clear_sent_items/${id}`, {
            method: 'DELETE'
        }),
        title: t('multiClearSentItems') + ' ' + t('success'),
        operationName: 'ClearSentItems'
    });
}

const fetchData = async () => {
    try {
        addressQuery.value = addressQuery.value.trim()
        const { results, count: addressCount } = await api.fetch(
            `/admin/address`
            + `?limit=${pageSize.value}`
            + `&offset=${(page.value - 1) * pageSize.value}`
            + (addressQuery.value ? `&query=${encodeURIComponent(addressQuery.value)}` : "")
            + (sortBy.value ? `&sort_by=${sortBy.value}` : "")
            + (sortOrder.value ? `&sort_order=${sortOrder.value}` : "")
        );
        data.value = results;
        if (page.value === 1 || addressCount > 0) {
            count.value = addressCount ?? 0;
        }
    } catch (error) {
        console.error(error);
        message.error(error.message || "error");
    }
}

const searchData = () => {
    if (page.value === 1) {
        fetchData();
    } else {
        page.value = 1;
    }
}

const handleSorterChange = (sorter) => {
    sortBy.value = sorter.columnKey || "";
    sortOrder.value = sorter.order || "";
    if (page.value === 1) {
        fetchData();
    } else {
        page.value = 1;
    }
}

function renderCount(row, key) {
    const sent = key === 'send_count'
    const view = t(sent ? 'viewSendBox' : 'viewMails')
    const value = row[key] ?? 0
    const open = () => openMailbox(row.name, sent ? 'sendBox' : 'mails')
    if (!privateSite.value) {
        return h(NButton, { text: true, onClick: () => value > 0 && open() }, {
            icon: () => h(NBadge, { value, showZero: true, max: 99, type: 'success' }),
            default: () => value > 0 ? view : '',
        })
    }
    const amount = numberFormat.value.format(value)
    const content = compact.value
        ? [t(sent ? 'sent' : 'received'), h('strong', amount)]
        : [h('strong', amount), value > 0 ? view : '']
    if (!value) return h('span', { class: 'account-count empty' }, content)
    return h(NButton, {
        class: 'account-count', text: true, type: 'primary', onClick: open,
        title: view, 'aria-label': `${view}: ${amount} · ${row.name}`,
    }, { default: () => content })
}

function renderActions(row) {
    const actions = {
        showCredential: () => showCredential(row),
        viewMails: row.mail_count > 0 && (() => openMailbox(row.name, 'mails')),
        viewSendBox: row.send_count > 0 && (() => openMailbox(row.name, 'sendBox')),
        clearInbox: row.mail_count > 0 && (() => {
            curClearInboxAddressId.value = row.id
            showClearInbox.value = true
        }),
        clearSentItems: row.send_count > 0 && (() => {
            curClearSentItemsAddressId.value = row.id
            showClearSentItems.value = true
        }),
        resetPassword: openSettings.value.enableAddressPassword && (() => {
            curResetPasswordAddressId.value = row.id
            showResetPassword.value = true
        }),
        delete: () => {
            curDeleteAddressId.value = row.id
            showDeleteAccount.value = true
        },
    }
    const keys = Object.keys(actions).filter(key => actions[key])
    if (!privateSite.value) {
        return h(NMenu, {
            mode: 'horizontal',
            options: [{
                label: t('actions'), icon: () => h(MenuFilled), key: 'action',
                children: keys.map(key => ({
                    key, label: () => h(NButton, { text: true, onClick: actions[key] }, { default: () => t(key) }),
                })),
            }],
        })
    }
    return h(NDropdown, {
        trigger: 'click', placement: 'bottom-end', onSelect: key => actions[key](),
        options: keys.map(key => ({ key, label: t(key) })),
    }, {
        default: () => h(NButton, {
            quaternary: true, class: 'account-more', title: t('actions'),
            'aria-label': t('actions') + ': ' + row.name, 'aria-haspopup': 'menu',
        }, {
            icon: () => h(NIcon, { component: MoreHorizRound }),
            default: () => compact.value ? null : t('actions'),
        }),
    })
}

function renderSummary(row) {
    return h('div', { class: 'account-summary' }, [
        h('strong', { dir: 'ltr' }, row.name),
        h('div', { class: 'account-volumes' }, [renderCount(row, 'mail_count'), renderCount(row, 'send_count')]),
        openSettings.value.enableAddressExpiry && renderAddressExpiryCell(row.expires_at, useUTCDate.value, t, nowMs.value),
    ])
}

const columns = computed(() => [
    {
        type: 'selection'
    },
    {
        title: "ID",
        key: "id",
        sorter: true,
        sortOrder: sortBy.value === 'id' ? sortOrder.value : false
    },
    {
        title: t('emailAddress'),
        key: "name",
        render: compact.value ? renderSummary : undefined,
        sorter: true,
        sortOrder: sortBy.value === 'name' ? sortOrder.value : false
    },
    {
        title: t('created_at'),
        key: "created_at",
        sorter: true,
        sortOrder: sortBy.value === 'created_at' ? sortOrder.value : false,
        render(row) {
            return utcToLocalDate(row.created_at, useUTCDate.value);
        }
    },
    {
        title: t('updated_at'),
        key: "updated_at",
        sorter: true,
        sortOrder: sortBy.value === 'updated_at' ? sortOrder.value : false,
        render(row) {
            return utcToLocalDate(row.updated_at, useUTCDate.value);
        }
    },
    ...(openSettings.value.enableAddressExpiry ? [{
        title: t('expires_at'),
        key: "expires_at",
        render(row) {
            return renderAddressExpiryCell(row.expires_at, useUTCDate.value, t, nowMs.value);
        }
    }] : []),
    {
        title: t('source_meta'),
        key: "source_meta",
        sorter: true,
        sortOrder: sortBy.value === 'source_meta' ? sortOrder.value : false,
        render(row) {
            const val = row.source_meta;
            if (!val) return '';
            const ipv4Regex = /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;
            const ipv6Regex = /^[0-9a-fA-F:]+$/;
            if (ipv4Regex.test(val) || (val.includes(':') && ipv6Regex.test(val) && !val.startsWith('tg:'))) {
                return h('a', {
                    href: `https://ip.im/${val}`,
                    target: '_blank',
                    rel: 'noopener noreferrer'
                }, val);
            }
            return val;
        }
    },
    ...['mail_count', 'send_count'].map(key => ({
        title: t(key), key, sorter: true,
        sortOrder: sortBy.value === key ? sortOrder.value : false,
        render: row => renderCount(row, key),
    })),
    {
        title: t('actions'),
        key: 'actions',
        width: compact.value ? 60 : undefined,
        render: renderActions,
    },
].filter(column => !compact.value || column.type === 'selection' || column.key === 'name' || column.key === 'actions'))

watch([page, pageSize], async () => {
    await fetchData()
})

onMounted(async () => {
    await fetchData()
})
</script>

<template>
    <div ref="pane" style="margin-top: 10px;" :class="{ 'private-accounts': privateSite }">
        <AddressCredentialModal v-model:show="showEmailCredential" :address="curEmailAddress"
            :jwt="curEmailCredential" />
        <n-modal v-model:show="showDeleteAccount" preset="dialog" :title="t('deleteMailbox')">
            <p>{{ t('deleteTip') }}</p>
            <template #action>
                <n-button :loading="loading" @click="deleteEmail" size="small" tertiary type="error">
                    {{ t('deleteMailbox') }}
                </n-button>
            </template>
        </n-modal>
        <n-modal v-model:show="showClearInbox" preset="dialog" :title="t('clearInbox')">
            <p>{{ t('clearInboxTip') }}</p>
            <template #action>
                <n-button :loading="loading" @click="clearInbox" size="small" tertiary type="error">
                    {{ t('clearInbox') }}
                </n-button>
            </template>
        </n-modal>
        <n-modal v-model:show="showClearSentItems" preset="dialog" :title="t('clearSentItems')">
            <p>{{ t('clearSentItemsTip') }}</p>
            <template #action>
                <n-button :loading="loading" @click="clearSentItems" size="small" tertiary type="error">
                    {{ t('clearSentItems') }}
                </n-button>
            </template>
        </n-modal>

        <n-modal v-model:show="showResetPassword" preset="dialog" :title="t('resetPassword')">
            <n-form-item :label="t('newPassword')">
                <n-input v-model:value="newPassword" type="password" placeholder="" show-password-on="click"
                    @keyup.enter="resetPassword" />
            </n-form-item>
            <template #action>
                <n-button :loading="loading" @click="resetPassword" size="small" tertiary type="info">
                    {{ t('resetPassword') }}
                </n-button>
            </template>
        </n-modal>
        <n-input-group style="margin-bottom: 10px;">
            <n-input v-model:value="addressQuery" clearable :placeholder="t('addressQueryTip')"
                :input-props="{ 'aria-label': t('emailAddress'), autocapitalize: 'none', spellcheck: false }"
                @keydown.enter="!$event.isComposing && searchData()" @clear="addressQuery = ''; searchData()" />
            <n-button @click="searchData" type="primary" tertiary>
                {{ t('query') }}
            </n-button>
        </n-input-group>

        <n-space v-if="showMultiActionBar" style="margin-bottom: 10px;">
            <n-button @click="multiActionSelectAll" tertiary>
                {{ t('selectAll') }}
            </n-button>
            <n-button @click="multiActionUnselectAll" tertiary>
                {{ t('unselectAll') }}
            </n-button>
            <n-popconfirm @positive-click="multiActionDeleteAccounts">
                <template #trigger>
                    <n-button tertiary type="error">{{ t('multiDelete') }}</n-button>
                </template>
                {{ t('multiDeleteTip') }}
            </n-popconfirm>
            <n-popconfirm @positive-click="multiActionClearInbox">
                <template #trigger>
                    <n-button tertiary type="warning">{{ t('multiClearInbox') }}</n-button>
                </template>
                {{ t('multiClearInboxTip') }}
            </n-popconfirm>
            <n-popconfirm @positive-click="multiActionClearSentItems">
                <template #trigger>
                    <n-button tertiary type="warning">{{ t('multiClearSentItems') }}</n-button>
                </template>
                {{ t('multiClearSentItemsTip') }}
            </n-popconfirm>
            <n-tag type="info">
                {{ t('selectedItems') }}: {{ selectedCount }}
            </n-tag>
        </n-space>
        <div :class="{ 'account-navigation': privateSite }">
            <template v-if="privateSite">
                <span>{{ t('itemCount') }}: {{ numberFormat.format(count) }}</span>
                <n-button v-if="narrow" tertiary size="small" @click="fullTable = !fullTable">
                    <template #icon><n-icon :component="compact ? TableRowsOutlined : ViewListOutlined" /></template>
                    {{ t(compact ? 'tableView' : 'listView') }}
                </n-button>
            </template>
            <div v-if="!privateSite || count > 20 || page > 1" class="page-controls">
                <n-pagination v-model:page="page" v-model:page-size="pageSize" :item-count="count"
                    :page-slot="narrow ? 5 : 9" :page-sizes="[20, 50, 100]" show-size-picker>
                    <template v-if="!privateSite" #prefix="{ itemCount }">
                        {{ t('itemCount') }}: {{ itemCount }}
                    </template>
                </n-pagination>
            </div>
        </div>
        <div style="overflow: auto;">
            <n-data-table v-model:checked-row-keys="checkedRowKeys" :columns="columns" :data="data" :bordered="false"
                :class="{ 'account-list': compact }" :size="compact ? 'small' : 'medium'"
                :row-key="row => row.id" remote @update:sorter="handleSorterChange" embedded />
        </div>

        <!-- Multi-action progress modal -->
        <n-modal v-model:show="showMultiActionModal" preset="dialog" :title="multiActionTitle" negative-text="OK">
            <n-space justify="center">
                <n-progress type="circle" status="info" :percentage="multiActionProgress.percentage">
                    <span style="text-align: center">
                        {{ multiActionProgress.tip }}
                    </span>
                </n-progress>
            </n-space>
        </n-modal>

    </div>
</template>

<style scoped>
.n-pagination {
    margin-top: 10px;
    margin-bottom: 10px;
}

.n-data-table {
    min-width: 1000px;
}
.page-controls { display: inline-block; max-width: 100%; overflow: auto; vertical-align: middle; }
.account-navigation {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 6px 14px;
    margin: 14px 0;
    min-height: 28px;
    font-variant-numeric: tabular-nums;
}
.account-navigation .n-pagination { margin: 0; flex-wrap: wrap; justify-content: center; row-gap: 8px; }
.private-accounts :deep(.n-input__input-el) { text-align: left; }
.private-accounts :deep(.n-data-table-td) { font-variant-numeric: tabular-nums; }
.private-accounts :deep(.account-count) { font-size: 13px; min-height: 32px; white-space: nowrap; }
.private-accounts :deep(.account-count strong) { margin-right: 6px; font-size: 15px; font-weight: 650; }
.private-accounts :deep(.account-count.empty) { display: inline-flex; align-items: center; color: var(--n-th-text-color); }
.account-list.n-data-table { min-width: 0; }
.account-list :deep(.account-summary) { padding-block: 4px; }
.account-list :deep(.account-summary > strong) { overflow-wrap: anywhere; font-size: 15px; font-weight: 600; }
.account-list :deep(.account-volumes) { display: flex; flex-wrap: wrap; gap: 0 16px; margin-top: 3px; }
.account-list :deep(.account-count strong) { margin: 0 0 0 6px; }
.account-list :deep(.account-more) { width: 40px; height: 40px; padding: 0; font-size: 20px; }
.account-list :deep(.account-more .n-button__icon) { margin-right: 0; }
@media (max-width: 560px) {
    .account-navigation .page-controls { flex-basis: 100%; margin-top: 5px; }
}
</style>
