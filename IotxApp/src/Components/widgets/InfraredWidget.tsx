import React, { useEffect, useRef, useState } from 'react';
import { useMqtt } from '../mqttContext';
import { RemoteIcon } from './icons';

// How long to wait for the device to confirm a code was sent
const CONFIRM_TIMEOUT = 5000;
// How long a message under the control stays visible
const FEEDBACK_TIME = 3000;

interface InfraredWidgetProps {
    title: string;
    deviceId: string;
    subscription: string;    // command topic
    value: number;           // last slot sent by the device (0 = none since its start-up)
    slots: string[];         // names of the stored codes, "" = empty slot
    timestamp: string;       // of the last message: a new one answers a command
    status: string;          // "ok", or why the last command was not carried out
    usable: boolean;         // false while offline or without recent data
}

interface Pending {
    slot: number;
    timestamp: string;       // timestamp of the device message when the command was sent
}

// Infrared remote: one button per stored code. Every press sends the code
// again (an air-conditioner code holds the whole state: power, mode,
// temperature...). The device answers with a new status message.
// The last slot sent is not necessarily the state of the appliance, which
// can also be changed with its own remote.
const InfraredWidget: React.FC<InfraredWidgetProps> = ({ title, deviceId, subscription, value, slots, timestamp, status, usable }) => {
    const { publishMessage } = useMqtt();
    const [pending, setPending] = useState<Pending | null>(null);
    const [feedback, setFeedback] = useState<{ text: string, tone: string } | null>(null);
    const pendingRef = useRef<Pending | null>(null);
    const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

    const later = (fn: () => void, ms: number) => { timers.current.push(setTimeout(fn, ms)); };
    useEffect(() => () => timers.current.forEach(clearTimeout), []);

    const showFeedback = (text: string, tone: string) => {
        setFeedback({ text, tone });
        later(() => setFeedback(null), FEEDBACK_TIME);
    };

    const slotName = (slot: number) => slots[slot - 1] || `Slot ${slot}`;

    // A new message from the device after the command: sent, or the reason why not.
    // (A periodic message with another slot is not an answer: keep waiting.)
    useEffect(() => {
        const p = pendingRef.current;
        if (!p || timestamp === p.timestamp) return;
        if (status && status !== "ok") {
            pendingRef.current = null;
            setPending(null);
            showFeedback(status, "danger");
        } else if (Number(value) === p.slot) {
            pendingRef.current = null;
            setPending(null);
            showFeedback(`Sent: ${slotName(p.slot)}`, "on");
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [timestamp, value, status]);

    const handleSend = (slot: number) => {
        if (!usable || pendingRef.current) return;
        const p = { slot, timestamp };
        publishMessage(subscription, JSON.stringify({ device_id: deviceId, value: slot }))
            .then(() => {
                pendingRef.current = p;
                setPending(p);
                later(() => {
                    if (pendingRef.current === p) {
                        pendingRef.current = null;
                        setPending(null);
                        showFeedback("No response from the device", "danger");
                    }
                }, CONFIRM_TIMEOUT);
            })
            .catch(() => showFeedback("Not sent: offline", "danger"));
    };

    // Empty slots are hidden
    const stored = slots
        .map((name, i) => ({ slot: i + 1, name }))
        .filter(s => s.name !== "");

    const last = Number(value);
    let foot = last >= 1 ? `Last sent: ${slotName(last)}` : "No code sent yet";
    let tone = "";
    if (pending) foot = `Sending ${slotName(pending.slot)}…`;
    if (feedback) { foot = feedback.text; tone = feedback.tone; }

    return (
        <>
            <div className="iotx-card-row iotx-card-control iotx-ir">
                <RemoteIcon color={pending ? "var(--iotx-on)" : "var(--iotx-accent)"} />
                {stored.length > 0 ? (
                    <div className="iotx-ir-slots" role="group" aria-label={`${title}: codes`}>
                        {stored.map(s => (
                            <button key={s.slot} type="button" className="iotx-ir-btn"
                                data-last={s.slot === last} data-sending={pending?.slot === s.slot}
                                disabled={!usable || pending !== null} onClick={() => handleSend(s.slot)}
                                title={s.name} aria-label={`${title}: send ${s.name}`}>
                                {s.name}
                            </button>
                        ))}
                    </div>
                ) : (
                    <span className="iotx-ir-none">No codes stored: learn them from the device page</span>
                )}
            </div>
            <span className="iotx-card-foot" data-tone={tone} aria-live="polite">{foot}</span>
        </>
    );
};

export default InfraredWidget;
